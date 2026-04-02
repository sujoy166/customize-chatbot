from dotenv import load_dotenv

load_dotenv()

import logging
import os
from datetime import datetime, timezone
from decimal import Decimal

import httpx
import psycopg2
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from openai import OpenAI
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel


logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

DATABASE_URL = os.getenv("DATABASE_URL")
AUTH_SERVICE_URL = os.getenv("AUTH_SERVICE_URL", "http://localhost:8081")
AGENT_SERVICE_URL = os.getenv("AGENT_SERVICE_URL", "http://localhost:8082")

llm = OpenAI(
    api_key=os.getenv("OPENROUTER_API_KEY"),
    base_url="https://openrouter.ai/api/v1",
    default_headers={
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "AI Agent Platform",
    },
)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    agentId: str
    message: str
    conversationId: str | None = None


def get_db():
    return psycopg2.connect(DATABASE_URL)


def normalize_row(row):
    if row is None:
        return None
    normalized = dict(row)
    for key, value in list(normalized.items()):
        if isinstance(value, datetime):
            normalized[key] = value.isoformat()
        elif isinstance(value, Decimal):
            normalized[key] = float(value)
        elif hasattr(value, "hex") and not isinstance(value, str):
            normalized[key] = str(value)
    return normalized


def init_db():
    conn = None
    try:
        conn = get_db()
        with conn.cursor() as cursor:
            cursor.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  agent_id   UUID NOT NULL,
                  started_at TIMESTAMP DEFAULT NOW()
                );
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS messages (
                  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                  content         TEXT NOT NULL,
                  created_at      TIMESTAMP DEFAULT NOW()
                );
                """
            )
        conn.commit()
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("init_db error: %s", exc)
        raise
    finally:
        if conn:
            conn.close()


@app.on_event("startup")
def on_startup():
    init_db()


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.detail})


@app.exception_handler(Exception)
async def unhandled_exception_handler(_: Request, exc: Exception):
    logger.error("Unhandled error: %s", exc)
    return JSONResponse(status_code=500, content={"error": "Internal server error"})


async def verify_api_key(api_key: str):
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{AUTH_SERVICE_URL}/auth/verify-apikey", headers={"x-api-key": api_key})
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid API key")
        return response.json()["data"]
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("verify_api_key error: %s", exc)
        raise HTTPException(status_code=401, detail="Invalid API key")


@app.post("/chat")
async def chat(payload: ChatRequest, x_api_key: str | None = Header(default=None)):
    if x_api_key:
        await verify_api_key(x_api_key)

    conv_id = payload.conversationId
    is_new = conv_id is None
    conn = None
    agent = None
    reply = "I'm temporarily unavailable. Please try again later."
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            agent_response = await client.get(f"{AGENT_SERVICE_URL}/agents/public/{payload.agentId}")
        if agent_response.status_code != 200:
            raise HTTPException(status_code=404, detail="Agent not found")
        agent = agent_response.json()["data"]

        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            if is_new:
                cursor.execute(
                    "INSERT INTO conversations (agent_id) VALUES (%s) RETURNING id",
                    (payload.agentId,),
                )
                conv_id = str(cursor.fetchone()["id"])
            cursor.execute(
                "INSERT INTO messages (conversation_id, role, content) VALUES (%s, %s, %s)",
                (conv_id, "user", payload.message),
            )
            cursor.execute(
                "SELECT role, content FROM messages WHERE conversation_id = %s ORDER BY created_at DESC LIMIT 10",
                (conv_id,),
            )
            history = list(reversed(cursor.fetchall()))
        conn.commit()

        if is_new and agent.get("webhook_url"):
            try:
                async with httpx.AsyncClient(timeout=3.0) as client:
                    await client.post(
                        agent["webhook_url"],
                        json={
                            "event": "conversation_started",
                            "agentId": payload.agentId,
                            "conversationId": str(conv_id),
                            "timestamp": datetime.utcnow().isoformat(),
                        },
                    )
            except Exception:
                pass

        llm_messages = [{"role": "system", "content": agent["system_prompt"]}] + [
            {"role": row["role"], "content": row["content"]} for row in history
        ]

        try:
            response = llm.chat.completions.create(
                model=agent["model"],
                messages=llm_messages,
                temperature=float(agent["temperature"]),
                max_tokens=1024,
            )
            reply = response.choices[0].message.content or reply
        except Exception as exc:
            logger.error("LLM error: %s", exc)
            reply = "I encountered an issue while processing your request. Please try again or contact support."

        with conn.cursor() as cursor:
            cursor.execute(
                "INSERT INTO messages (conversation_id, role, content) VALUES (%s, %s, %s)",
                (conv_id, "assistant", reply),
            )
        conn.commit()
        return {"data": {"reply": reply, "conversationId": str(conv_id)}}
    except HTTPException:
        if conn:
            conn.rollback()
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("chat error: %s", exc)
        return {"data": {"reply": reply, "conversationId": str(conv_id) if conv_id else None}}
    finally:
        if conn:
            conn.close()


@app.get("/conversations/{agent_id}")
def list_conversations(agent_id: str):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT
                  c.id,
                  c.started_at,
                  COUNT(m.id) AS message_count,
                  MIN(m.content) FILTER (WHERE m.role = 'user') AS first_message
                FROM conversations c
                LEFT JOIN messages m ON m.conversation_id = c.id
                WHERE c.agent_id = %s
                GROUP BY c.id, c.started_at
                ORDER BY c.started_at DESC
                """,
                (agent_id,),
            )
            rows = cursor.fetchall()
        data = []
        for row in rows:
            data.append(
                {
                    "id": str(row["id"]),
                    "startedAt": row["started_at"].isoformat() if row["started_at"] else None,
                    "messageCount": int(row["message_count"]),
                    "firstMessage": row["first_message"] or "",
                }
            )
        return {"data": data}
    except Exception as exc:
        logger.error("list_conversations error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/conversations/{conv_id}/messages")
def conversation_messages(conv_id: str):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT id, role, content, created_at FROM messages WHERE conversation_id = %s ORDER BY created_at ASC",
                (conv_id,),
            )
            rows = cursor.fetchall()
        messages = []
        for row in rows:
            messages.append(
                {
                    "id": str(row["id"]),
                    "role": row["role"],
                    "content": row["content"],
                    "createdAt": row["created_at"].isoformat() if row["created_at"] else None,
                }
            )
        return {"data": {"messages": messages}}
    except Exception as exc:
        logger.error("conversation_messages error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/analytics/{agent_id}")
def analytics(agent_id: str):
    conn = None
    try:
        conn = get_db()
        with conn.cursor() as cursor:
            cursor.execute("SELECT COUNT(*) FROM conversations WHERE agent_id = %s", (agent_id,))
            total_conversations = cursor.fetchone()[0]
            cursor.execute(
                "SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = %s",
                (agent_id,),
            )
            total_messages = cursor.fetchone()[0]
            cursor.execute(
                "SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = %s",
                (agent_id,),
            )
            last_activity = cursor.fetchone()[0]
        # Ensure ISO format includes timezone (Z for UTC)
        last_activity_str = None
        if last_activity:
            iso_str = last_activity.isoformat()
            last_activity_str = iso_str if iso_str.endswith("Z") or "+" in iso_str else iso_str + "Z"
        return {
            "data": {
                "totalConversations": int(total_conversations),
                "totalMessages": int(total_messages),
                "lastActivity": last_activity_str,
            }
        }
    except Exception as exc:
        logger.error("analytics error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/health")
def health():
    return {"status": "ok"}

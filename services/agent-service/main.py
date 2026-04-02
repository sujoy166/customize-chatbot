from dotenv import load_dotenv

load_dotenv()

import hashlib
import logging
import os
import uuid
from datetime import datetime
from decimal import Decimal

import httpx
import psycopg2
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field


logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

DATABASE_URL = os.getenv("DATABASE_URL")
AUTH_SERVICE_URL = os.getenv("AUTH_SERVICE_URL", "http://localhost:8081")
CHAT_SERVICE_URL = os.getenv("CHAT_SERVICE_URL", "http://localhost:8083")

FREE_MODELS = [
    {"label": "StepFun Step 3.5 Flash (Default, Fast)", "value": "stepfun-ai/step-3.5-flash:free"},
    {"label": "MiniMax M2.5 — 196K context", "value": "minimax/minimax-m2.5:free"},
    {"label": "Mistral Small 3.2 — 128K context", "value": "mistralai/mistral-small-3.2-24b-instruct:free"},
    {"label": "Google Gemma 3 12B — 128K context", "value": "google/gemma-3-12b-it:free"},
    {"label": "Meta Llama 3.3 8B Instruct", "value": "meta-llama/llama-3.3-8b-instruct:free"},
]

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateAgentRequest(BaseModel):
    name: str
    system_prompt: str
    temperature: float = Field(ge=0.0, le=1.0)
    model: str
    webhook_url: str | None = None


class UpdateAgentRequest(BaseModel):
    name: str | None = None
    system_prompt: str | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=1.0)
    model: str | None = None
    webhook_url: str | None = None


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
                CREATE TABLE IF NOT EXISTS agents (
                  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id       UUID NOT NULL,
                  name          TEXT NOT NULL,
                  system_prompt TEXT NOT NULL,
                  temperature   DECIMAL(3,2) DEFAULT 0.7,
                  model         TEXT NOT NULL DEFAULT 'stepfun-ai/step-3.5-flash:free',
                  webhook_url   TEXT,
                  created_at    TIMESTAMP DEFAULT NOW()
                );
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS api_keys (
                  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id    UUID UNIQUE NOT NULL,
                  key_hash   TEXT NOT NULL,
                  created_at TIMESTAMP DEFAULT NOW()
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


async def get_current_user(authorization: str = Header(None)):
    if authorization is None or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{AUTH_SERVICE_URL}/auth/verify", headers={"Authorization": authorization})
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="Unauthorized")
        return response.json()["data"]
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("get_current_user error: %s", exc)
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/agents/models")
def get_models():
    return {"data": FREE_MODELS}


@app.post("/agents", status_code=201)
def create_agent(payload: CreateAgentRequest, current_user=Depends(get_current_user)):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                INSERT INTO agents (user_id, name, system_prompt, temperature, model, webhook_url)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, user_id, name, system_prompt, temperature, model, webhook_url, created_at
                """,
                (
                    current_user["userId"],
                    payload.name,
                    payload.system_prompt,
                    payload.temperature,
                    payload.model,
                    payload.webhook_url,
                ),
            )
            agent = normalize_row(cursor.fetchone())
        conn.commit()
        return {"data": {"agent": agent}}
    except HTTPException:
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("create_agent error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/agents")
def list_agents(current_user=Depends(get_current_user)):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT id, user_id, name, system_prompt, temperature, model, webhook_url, created_at FROM agents WHERE user_id = %s ORDER BY created_at DESC",
                (current_user["userId"],),
            )
            agents = [normalize_row(row) for row in cursor.fetchall()]
        return {"data": agents}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("list_agents error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/agents/public/{id}")
def get_public_agent(id: str):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT id, name, system_prompt, temperature, model, webhook_url FROM agents WHERE id = %s",
                (id,),
            )
            agent = cursor.fetchone()
        if not agent:
            raise HTTPException(status_code=404, detail="Agent not found")
        normalized = normalize_row(agent)
        return {"data": normalized}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("get_public_agent error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.put("/agents/{id}")
def update_agent(id: str, payload: UpdateAgentRequest, current_user=Depends(get_current_user)):
    conn = None
    try:
        fields = []
        values = []
        if payload.name is not None:
            fields.append("name = %s")
            values.append(payload.name)
        if payload.system_prompt is not None:
            fields.append("system_prompt = %s")
            values.append(payload.system_prompt)
        if payload.temperature is not None:
            fields.append("temperature = %s")
            values.append(payload.temperature)
        if payload.model is not None:
            fields.append("model = %s")
            values.append(payload.model)
        if payload.webhook_url is not None:
            fields.append("webhook_url = %s")
            values.append(payload.webhook_url)
        if not fields:
            raise HTTPException(status_code=400, detail="No fields to update")
        values.extend([id, current_user["userId"]])
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                f"""
                UPDATE agents
                SET {', '.join(fields)}
                WHERE id = %s AND user_id = %s
                RETURNING id, user_id, name, system_prompt, temperature, model, webhook_url, created_at
                """,
                values,
            )
            agent = cursor.fetchone()
        if not agent:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Agent not found")
        conn.commit()
        return {"data": {"agent": normalize_row(agent)}}
    except HTTPException:
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("update_agent error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.delete("/agents/{id}", status_code=204)
def delete_agent(id: str, current_user=Depends(get_current_user)):
    conn = None
    try:
        conn = get_db()
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM agents WHERE id = %s AND user_id = %s RETURNING id", (id, current_user["userId"]))
            deleted = cursor.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Agent not found")
        conn.commit()
        return Response(status_code=204)
    except HTTPException:
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("delete_agent error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/agents/{id}/analytics")
async def agent_analytics(id: str, current_user=Depends(get_current_user)):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute("SELECT 1 FROM agents WHERE id = %s AND user_id = %s", (id, current_user["userId"]))
            owned = cursor.fetchone()
        if not owned:
            raise HTTPException(status_code=404, detail="Agent not found")
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{CHAT_SERVICE_URL}/analytics/{id}")
        return response.json()
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("agent_analytics error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.post("/apikeys")
def create_api_key(current_user=Depends(get_current_user)):
    raw_key = str(uuid.uuid4()).replace("-", "") + str(uuid.uuid4()).replace("-", "")
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    conn = None
    try:
        conn = get_db()
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO api_keys (user_id, key_hash)
                VALUES (%s, %s)
                ON CONFLICT (user_id) DO UPDATE
                SET key_hash = EXCLUDED.key_hash, created_at = NOW()
                """,
                (current_user["userId"], key_hash),
            )
        conn.commit()
        return {"data": {"key": raw_key}}
    except HTTPException:
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("create_api_key error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/apikeys")
def get_api_key(current_user=Depends(get_current_user)):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute("SELECT created_at FROM api_keys WHERE user_id = %s", (current_user["userId"],))
            row = cursor.fetchone()
        return {
            "data": {
                "hasKey": bool(row),
                "createdAt": row["created_at"].isoformat() if row and row.get("created_at") else None,
            }
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("get_api_key error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/health")
def health():
    return {"status": "ok"}

from dotenv import load_dotenv

load_dotenv()

import hashlib
import logging
import os
from datetime import datetime, timedelta, timezone

import psycopg2
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from jose import JWTError, jwt
from passlib.context import CryptContext
from psycopg2 import errors
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel


logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

DATABASE_URL = os.getenv("DATABASE_URL")
JWT_SECRET = os.getenv("JWT_SECRET", "change_me")
JWT_ALGORITHM = "HS256"
TOKEN_EXPIRE_DAYS = 7

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AuthRequest(BaseModel):
    email: str
    password: str


def get_db():
    conn = psycopg2.connect(DATABASE_URL)
    conn.autocommit = False
    return conn


def row_to_dict(row):
    if row is None:
        return None
    result = dict(row)
    for key, value in list(result.items()):
        if isinstance(value, datetime):
            result[key] = value.isoformat()
        elif hasattr(value, "hex") and not isinstance(value, str):
            result[key] = str(value)
    return result


def create_token(user_id: str, email: str) -> str:
    payload = {
        "userId": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def init_db():
    conn = None
    try:
        conn = get_db()
        with conn.cursor() as cursor:
            cursor.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  email       TEXT UNIQUE NOT NULL,
                  password    TEXT NOT NULL,
                  created_at  TIMESTAMP DEFAULT NOW()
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


@app.post("/auth/signup", status_code=201)
def signup(payload: AuthRequest):
    conn = None
    try:
        conn = get_db()
        hashed_password = pwd_context.hash(payload.password)
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            try:
                cursor.execute(
                    "INSERT INTO users (email, password) VALUES (%s, %s) RETURNING id, email",
                    (payload.email, hashed_password),
                )
                user = row_to_dict(cursor.fetchone())
                conn.commit()
            except errors.UniqueViolation:
                conn.rollback()
                raise HTTPException(status_code=400, detail="Email already exists")
        token = create_token(str(user["id"]), user["email"])
        return {"data": {"token": token}}
    except HTTPException:
        raise
    except Exception as exc:
        if conn:
            conn.rollback()
        logger.error("signup error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.post("/auth/login")
def login(payload: AuthRequest):
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute("SELECT id, email, password FROM users WHERE email = %s", (payload.email,))
            user = cursor.fetchone()
        if not user or not pwd_context.verify(payload.password, user["password"]):
            raise HTTPException(status_code=401, detail="Invalid credentials")
        token = create_token(str(user["id"]), user["email"])
        return {"data": {"token": token}}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("login error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/auth/verify")
def verify(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid token")
    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return {"data": {"userId": payload["userId"], "email": payload["email"]}}
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")


@app.get("/auth/verify-apikey")
def verify_apikey(x_api_key: str = Header(None)):
    if not x_api_key:
        raise HTTPException(status_code=401, detail="Invalid API key")
    key_hash = hashlib.sha256(x_api_key.encode()).hexdigest()
    conn = None
    try:
        conn = get_db()
        with conn.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute("SELECT user_id FROM api_keys WHERE key_hash = %s", (key_hash,))
            row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="Invalid API key")
        return {"data": {"userId": str(row["user_id"])}}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("verify_apikey error: %s", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
    finally:
        if conn:
            conn.close()


@app.get("/health")
def health():
    return {"status": "ok"}

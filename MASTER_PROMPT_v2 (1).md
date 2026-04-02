# MASTER BUILD PROMPT — AI Agent Management Platform (v2)
> Paste this entire file into your AI assistant (Claude, Cursor, Windsurf, etc.) to have it build the complete project for you. The assistant must write every file in full — no placeholders, no summaries, no TODOs.

---

## YOUR ROLE

You are a **senior full-stack engineer**. Build a complete, working, production-ready **AI Agent Management Platform** from scratch using Python on the backend. Follow every instruction below exactly. Write all files in full. Do not skip sections. Do not use placeholder comments.

---

## WHAT WE ARE BUILDING

A SaaS platform where:
1. Users sign up / log in with email + password
2. Users create AI chatbot "agents" with custom system prompts, temperature, and model selection
3. Each agent gets a unique public URL like `/chat/{agentId}`
4. Anyone (no login needed) can chat with an agent at that URL
5. All conversations and messages are saved and viewable in a dashboard
6. Per-agent analytics (conversation count, message count, last activity)
7. Webhook support: fires a POST when a new conversation starts
8. API key per user for programmatic chat access

---

## TECH STACK (Do not deviate)

| Layer | Technology |
|---|---|
| Backend | **Python 3.11 + FastAPI** |
| Database | **NeonDB** (serverless Postgres) via `psycopg2-binary` |
| Frontend | **Next.js 15** with TypeScript + Tailwind CSS |
| LLM | **OpenRouter API** (via `openai` Python package, free models) |
| Package Manager | `pnpm` (frontend) / `pip` (backend) |
| Containerization | Docker + Docker Compose |

---

## MONOREPO FOLDER STRUCTURE

Create this exact structure:

```
ai-agent-platform/
├── services/
│   ├── auth-service/         (FastAPI, port 8081)
│   │   ├── main.py
│   │   ├── requirements.txt
│   │   └── Dockerfile
│   ├── agent-service/        (FastAPI, port 8082)
│   │   ├── main.py
│   │   ├── requirements.txt
│   │   └── Dockerfile
│   └── chat-service/         (FastAPI, port 8083)
│       ├── main.py
│       ├── requirements.txt
│       └── Dockerfile
├── frontend/                 (Next.js, port 3000)
│   ├── src/
│   │   └── app/
│   │       ├── layout.tsx
│   │       ├── page.tsx
│   │       ├── login/page.tsx
│   │       ├── signup/page.tsx
│   │       ├── dashboard/page.tsx
│   │       ├── agent/[id]/page.tsx
│   │       └── chat/[agentId]/page.tsx
│   ├── package.json
│   ├── tailwind.config.ts
│   ├── tsconfig.json
│   ├── next.config.ts
│   └── Dockerfile
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

---

## ENVIRONMENT VARIABLES

### `.env.example` (commit this, never commit `.env`)

```env
# Get from https://neon.tech (free tier)
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require

# Any random secret string, min 32 chars
JWT_SECRET=change_me_to_a_long_random_secret_string

# Get from https://openrouter.ai (free tier)
OPENROUTER_API_KEY=sk-or-v1-...

# Internal Docker network URLs (used inside containers)
AUTH_SERVICE_URL=http://auth-service:8081
AGENT_SERVICE_URL=http://agent-service:8082
CHAT_SERVICE_URL=http://chat-service:8083

# Browser-accessible URLs (used by Next.js frontend)
NEXT_PUBLIC_AUTH_URL=http://localhost:8081
NEXT_PUBLIC_AGENT_URL=http://localhost:8082
NEXT_PUBLIC_CHAT_URL=http://localhost:8083
```

### `.gitignore`
```
.env
__pycache__/
*.pyc
*.pyo
node_modules/
.next/
.DS_Store
*.egg-info/
dist/
build/
.venv/
venv/
```

---

## DATABASE SCHEMA

All three services connect to **the same NeonDB Postgres database** using `DATABASE_URL`. Each service creates its own tables on startup with `CREATE TABLE IF NOT EXISTS` — idempotent, safe to run multiple times.

### auth-service creates:
```sql
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT UNIQUE NOT NULL,
  password    TEXT NOT NULL,
  created_at  TIMESTAMP DEFAULT NOW()
);
```

### agent-service creates:
```sql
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

CREATE TABLE IF NOT EXISTS api_keys (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID UNIQUE NOT NULL,
  key_hash   TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

### chat-service creates:
```sql
CREATE TABLE IF NOT EXISTS conversations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id   UUID NOT NULL,
  started_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content         TEXT NOT NULL,
  created_at      TIMESTAMP DEFAULT NOW()
);
```

---

## BACKEND SERVICE 1: auth-service (port 8081)

### `services/auth-service/requirements.txt`
```
fastapi==0.111.0
uvicorn==0.30.1
psycopg2-binary==2.9.9
python-jose[cryptography]==3.3.0
passlib[bcrypt]==1.7.4
python-dotenv==1.0.0
bcrypt==4.1.3
```

> **Pinning note**: use exact versions above. Do not use `>=` ranges.

### `services/auth-service/main.py`

Write the complete file. Requirements:

1. `from dotenv import load_dotenv; load_dotenv()` at the very top, before any `os.getenv()` calls
2. FastAPI app with CORSMiddleware: `allow_origins=["*"]`, `allow_methods=["*"]`, `allow_headers=["*"]`
3. On app startup (`@app.on_event("startup")`), call `init_db()` which runs the `CREATE TABLE IF NOT EXISTS` for `users` and also for `api_keys` (so `/auth/verify-apikey` can query it even before agent-service runs)
4. `get_db()` returns a new `psycopg2.connect(DATABASE_URL)` connection with `autocommit=False`
5. Always close DB connections in `finally` blocks
6. JWT: 7-day expiry, payload keys `userId` and `email`, algorithm `HS256`, secret from `JWT_SECRET` env var
7. All success responses: `{"data": {...}}`
8. All error responses: `{"error": "human readable message"}` with proper HTTP status code

**Endpoints:**

`POST /auth/signup`
- Request body (Pydantic model): `{ "email": str, "password": str }`
- Hash password with `passlib.context.CryptContext(schemes=["bcrypt"])`
- Insert into `users` table
- On duplicate email (psycopg2 `UniqueViolation`): return HTTP 400 `{"error": "Email already exists"}`
- On success: return HTTP 201 `{"data": {"token": <jwt_token>}}`

`POST /auth/login`
- Request body: `{ "email": str, "password": str }`
- Fetch user by email; if not found return HTTP 401 `{"error": "Invalid credentials"}`
- Verify bcrypt hash; if wrong return HTTP 401 `{"error": "Invalid credentials"}`
- Return HTTP 200 `{"data": {"token": <jwt_token>}}`

`GET /auth/verify`
- Header: `Authorization: Bearer <token>`
- Decode JWT with `python-jose`; if invalid/expired return HTTP 401 `{"error": "Invalid token"}`
- Return HTTP 200 `{"data": {"userId": <uuid_str>, "email": <email>}}`

`GET /auth/verify-apikey`
- Header: `x-api-key: <raw_key>`
- SHA-256 hash the raw key: `hashlib.sha256(raw_key.encode()).hexdigest()`
- Look up `key_hash` in `api_keys` table
- If not found: HTTP 401 `{"error": "Invalid API key"}`
- Return HTTP 200 `{"data": {"userId": <uuid_str>}}`

`GET /health`
- Returns `{"status": "ok"}` — used by Docker health checks

### `services/auth-service/Dockerfile`
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8081
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8081"]
```

---

## BACKEND SERVICE 2: agent-service (port 8082)

### `services/agent-service/requirements.txt`
```
fastapi==0.111.0
uvicorn==0.30.1
psycopg2-binary==2.9.9
python-dotenv==1.0.0
httpx==0.27.0
```

### `services/agent-service/main.py`

Write the complete file. Requirements:

1. `load_dotenv()` at the top
2. FastAPI app with CORSMiddleware (`allow_origins=["*"]`, all methods, all headers)
3. On startup: create `agents` and `api_keys` tables
4. `get_db()` returns new psycopg2 connection, always close in `finally`
5. `get_current_user(authorization: str = Header(None))` — async dependency:
   - If `authorization` is None or doesn't start with `"Bearer "`: raise HTTP 401
   - Call `GET {AUTH_SERVICE_URL}/auth/verify` with `headers={"Authorization": authorization}` using `httpx.AsyncClient(timeout=5.0)`
   - If response status != 200: raise HTTP 401 `{"error": "Unauthorized"}`
   - Return the `response.json()["data"]` dict (`{"userId": ..., "email": ...}`)
6. Define this constant:

```python
FREE_MODELS = [
    {"label": "StepFun Step 3.5 Flash (Default, Fast)", "value": "stepfun-ai/step-3.5-flash:free"},
    {"label": "MiniMax M2.5 — 196K context", "value": "minimax/minimax-m2.5:free"},
    {"label": "Mistral Small 3.2 — 128K context", "value": "mistralai/mistral-small-3.2-24b-instruct:free"},
    {"label": "Google Gemma 3 12B — 128K context", "value": "google/gemma-3-12b-it:free"},
    {"label": "Meta Llama 3.3 8B Instruct", "value": "meta-llama/llama-3.3-8b-instruct:free"},
]
```

**Endpoints:**

`GET /agents/models` *(no auth)*
- Returns `{"data": FREE_MODELS}`

`POST /agents` *(auth required)*
- Body Pydantic model: `{ name: str, system_prompt: str, temperature: float (0.0–1.0), model: str, webhook_url: Optional[str] = None }`
- Validate: `0.0 <= temperature <= 1.0`, if not → HTTP 400
- Insert agent with `user_id` from JWT
- Return HTTP 201 `{"data": {"agent": {id, user_id, name, system_prompt, temperature, model, webhook_url, created_at}}}`

`GET /agents` *(auth required)*
- Return all agents for current user ordered by `created_at DESC`
- Return `{"data": [...]}`

`PUT /agents/{id}` *(auth required)*
- Body: same fields as POST, all optional
- Only update provided fields; ownership check (user_id must match)
- Return updated agent or HTTP 404

`DELETE /agents/{id}` *(auth required)*
- Delete only if `user_id` matches current user
- If not found or not owned: HTTP 404 `{"error": "Agent not found"}`
- Return HTTP 204 (no body)

`GET /agents/public/{id}` *(NO auth — called by chat-service and browser)*
- Return `{id, name, system_prompt, temperature, model, webhook_url}`
- HTTP 404 if not found
- **IMPORTANT**: This route must be defined BEFORE `/agents/{id}` in the file to avoid FastAPI routing the literal string "public" as a UUID

`GET /agents/{id}/analytics` *(auth required)*
- Ownership check; if not owned: HTTP 404
- Call `GET {CHAT_SERVICE_URL}/analytics/{id}` via `httpx.AsyncClient(timeout=5.0)`
- Forward the JSON response

`POST /apikeys` *(auth required)*
- `raw_key = str(uuid.uuid4()).replace("-", "") + str(uuid.uuid4()).replace("-", "")` (64-char key)
- `key_hash = hashlib.sha256(raw_key.encode()).hexdigest()`
- `INSERT INTO api_keys (user_id, key_hash) VALUES (%s, %s) ON CONFLICT (user_id) DO UPDATE SET key_hash = EXCLUDED.key_hash, created_at = NOW()`
- Return `{"data": {"key": raw_key}}` — **this is shown only once, never stored raw**

`GET /apikeys` *(auth required)*
- Query `api_keys` by `user_id`
- Return `{"data": {"hasKey": true/false, "createdAt": <timestamp or null>}}`

`GET /health`
- Returns `{"status": "ok"}`

### `services/agent-service/Dockerfile`
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8082
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8082"]
```

---

## BACKEND SERVICE 3: chat-service (port 8083)

### `services/chat-service/requirements.txt`
```
fastapi==0.111.0
uvicorn==0.30.1
psycopg2-binary==2.9.9
python-dotenv==1.0.0
httpx==0.27.0
openai==1.35.0
```

### `services/chat-service/main.py`

Write the complete file. Requirements:

1. `load_dotenv()` at the top
2. FastAPI app with CORSMiddleware (`allow_origins=["*"]`, all methods, all headers)
3. On startup: create `conversations` and `messages` tables
4. `get_db()` returns psycopg2 connection, close in `finally`
5. OpenRouter LLM client (module-level singleton):

```python
from openai import OpenAI

llm = OpenAI(
    api_key=os.getenv("OPENROUTER_API_KEY"),
    base_url="https://openrouter.ai/api/v1",
    default_headers={
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "AI Agent Platform"
    }
)
```

**Endpoints:**

`POST /chat`
- Body Pydantic model: `{ agentId: str, message: str, conversationId: Optional[str] = None }`
- Optional header: `x-api-key` (for programmatic access — validate via `GET {AUTH_SERVICE_URL}/auth/verify-apikey` if provided; if invalid return HTTP 401)
- Step 1: Fetch agent config: `GET {AGENT_SERVICE_URL}/agents/public/{agentId}`. If response != 200, return HTTP 404 `{"error": "Agent not found"}`
- Step 2: If `conversationId` is None, create a new row in `conversations` and set `is_new = True`, else set `is_new = False`
- Step 3: If `is_new` and `agent["webhook_url"]` is not None/empty — fire-and-forget webhook:
  ```python
  try:
      async with httpx.AsyncClient(timeout=3.0) as client:
          await client.post(agent["webhook_url"], json={
              "event": "conversation_started",
              "agentId": agentId,
              "conversationId": str(conv_id),
              "timestamp": datetime.utcnow().isoformat()
          })
  except Exception:
      pass  # Never let webhook failure break the chat
  ```
- Step 4: Save user message to `messages` table
- Step 5: Fetch last 10 messages of this conversation from `messages` table ordered by `created_at ASC`
- Step 6: Build LLM message list:
  ```python
  [{"role": "system", "content": agent["system_prompt"]}] + [{"role": m["role"], "content": m["content"]} for m in history]
  ```
- Step 7: Call OpenRouter:
  ```python
  response = llm.chat.completions.create(
      model=agent["model"],
      messages=llm_messages,
      temperature=float(agent["temperature"]),
      max_tokens=1024
  )
  reply = response.choices[0].message.content
  ```
  On any exception, log the error and return `"I'm temporarily unavailable. Please try again later."`
- Step 8: Save assistant reply to `messages` table
- Return: `{"data": {"reply": reply, "conversationId": str(conv_id)}}`

`GET /conversations/{agent_id}`
- SQL:
  ```sql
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
  ```
- Return `{"data": [{"id":..., "startedAt":..., "messageCount":..., "firstMessage":...}]}`

`GET /conversations/{conv_id}/messages`
- Select all messages for `conversation_id = conv_id` ordered by `created_at ASC`
- Return `{"data": {"messages": [{"id":..., "role":..., "content":..., "createdAt":...}]}}`

`GET /analytics/{agent_id}`
- SQL queries:
  ```sql
  SELECT COUNT(*) FROM conversations WHERE agent_id = %s;
  SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = %s;
  SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = %s;
  ```
- Return `{"data": {"totalConversations": N, "totalMessages": N, "lastActivity": <ISO timestamp or null>}}`

`GET /health`
- Returns `{"status": "ok"}`

### `services/chat-service/Dockerfile`
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8083
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8083"]
```

---

## DOCKER COMPOSE

### `docker-compose.yml`

```yaml
version: "3.8"

services:
  auth-service:
    build: ./services/auth-service
    ports:
      - "8081:8081"
    env_file: .env
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8081/health"]
      interval: 10s
      timeout: 5s
      retries: 5

  agent-service:
    build: ./services/agent-service
    ports:
      - "8082:8082"
    env_file: .env
    restart: unless-stopped
    depends_on:
      auth-service:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8082/health"]
      interval: 10s
      timeout: 5s
      retries: 5

  chat-service:
    build: ./services/chat-service
    ports:
      - "8083:8083"
    env_file: .env
    restart: unless-stopped
    depends_on:
      auth-service:
        condition: service_healthy
      agent-service:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8083/health"]
      interval: 10s
      timeout: 5s
      retries: 5

  frontend:
    build: ./frontend
    ports:
      - "3000:3000"
    env_file: .env
    restart: unless-stopped
    depends_on:
      - auth-service
      - agent-service
      - chat-service
```

> **Note**: The `healthcheck` `depends_on` conditions prevent race conditions where agent-service tries to call auth-service before it's ready. Install `curl` in Dockerfiles if needed: `RUN apt-get update && apt-get install -y curl && rm -rf /var/lib/apt/lists/*`

---

## FRONTEND (Next.js 15 + TypeScript + Tailwind CSS)

### Bootstrap command (run once):
```bash
npx create-next-app@latest frontend --typescript --tailwind --app --src-dir --no-eslint
cd frontend
pnpm install
```

### `frontend/next.config.ts`
```typescript
import type { NextConfig } from "next";
const nextConfig: NextConfig = {};
export default nextConfig;
```

### Design System

- **Dark mode by default.** Root background: `#0f0f0f`
- **Cards**: `bg-[#1a1a1a]` with border `border-[#2a2a2a]`
- **Primary accent**: Purple — `bg-[#7c3aed]` hover `bg-[#6d28d9]`
- **Danger**: Red — `bg-red-600` hover `bg-red-700`
- **Typography**: Inter via `next/font/google`
- **Responsive**: single column below `md` breakpoint
- **Loading states**: spinner SVG on all async buttons while loading
- **Toast notifications**: fixed bottom-right corner, auto-dismiss after 3s, green for success, red for error
- **Empty states**: friendly centered message with icon when lists are empty
- **No TypeScript `any`** unless completely unavoidable — define proper interfaces

### TypeScript Interfaces (define these in a shared file or inline)

```typescript
interface Agent {
  id: string;
  name: string;
  systemPrompt: string;
  temperature: number;
  model: string;
  webhookUrl?: string;
  createdAt: string;
}

interface Conversation {
  id: string;
  startedAt: string;
  messageCount: number;
  firstMessage: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

interface Analytics {
  totalConversations: number;
  totalMessages: number;
  lastActivity: string | null;
}
```

---

### `frontend/src/app/layout.tsx`

- Import `Inter` from `next/font/google`
- Apply font class to `<body>`
- Set `<body style={{backgroundColor: '#0f0f0f', color: '#fff'}}>` 
- Include a simple `ToastProvider` context that provides `showToast(message, type: 'success'|'error')` globally
- Render `<Toast>` component absolutely positioned bottom-right
- Export `metadata` with `title: "AgentForge"` and `description: "AI Agent Management Platform"`

---

### `frontend/src/app/page.tsx`

Client component. On mount:
- Check `localStorage.getItem("token")`
- If exists → `router.replace("/dashboard")`
- Else → `router.replace("/login")`
- Render a centered loading spinner while redirect is happening

---

### `frontend/src/app/login/page.tsx`

Full login page (client component):
- Centered card on dark background with `AgentForge` branding
- Email + password form fields
- "Sign In" button with loading spinner during submission
- `POST {NEXT_PUBLIC_AUTH_URL}/auth/login` with `{email, password}`
- On success: `localStorage.setItem("token", data.token)` → redirect to `/dashboard`
- On error: show error message below form (red text)
- "Don't have an account? Sign up" link to `/signup`

---

### `frontend/src/app/signup/page.tsx`

Full signup page (client component):
- Same layout as login
- Email + password + confirm password fields
- Validate passwords match client-side before submitting
- `POST {NEXT_PUBLIC_AUTH_URL}/auth/signup` with `{email, password}`
- On success: save token, redirect to `/dashboard`
- On error: show error message
- "Already have an account? Sign in" link to `/login`

---

### `frontend/src/app/dashboard/page.tsx`

Main protected page (client component).

**Auth guard**: On mount, check `localStorage.getItem("token")`. If not found → `router.replace("/login")`. Also call `GET {NEXT_PUBLIC_AUTH_URL}/auth/verify` with the token; if 401 → clear token and redirect.

**Sections:**

**1. Navbar**
- Left: "AgentForge" logo/wordmark in purple
- Right: user email + "Logout" button
- Logout: `localStorage.removeItem("token")` → redirect to `/login`

**2. Create Agent Form** (collapsible section, collapsed by default, toggle with "＋ New Agent" button)

Fields (all with proper labels):
- **Agent Name** — `<input type="text" required />`
- **System Prompt** — `<textarea rows={4} required />`
- **Temperature** — range slider 0.0–1.0 step 0.1 with live value display (e.g., `0.7`)
- **Model** — `<select>` populated from `GET {NEXT_PUBLIC_AGENT_URL}/agents/models` on mount
- **Webhook URL** — `<input type="url" placeholder="https://... (optional)" />`
- **Create Agent** button with loading spinner

On submit: `POST {NEXT_PUBLIC_AGENT_URL}/agents` with Bearer token. On success: show success toast, collapse form, refresh agents list.

**3. Agents List**

Fetch `GET {NEXT_PUBLIC_AGENT_URL}/agents` with Bearer token. Display as a responsive grid of cards.

Each agent card shows:
- Agent name (large) + model name (small, muted)
- Created date formatted (e.g., "Apr 2, 2026")
- Three action buttons:
  - **"💬 Chat"** → `window.open("/chat/{agentId}", "_blank")`
  - **"📊 Details"** → `router.push("/agent/{id}")`
  - **"🗑 Delete"** → confirm dialog → `DELETE {NEXT_PUBLIC_AGENT_URL}/agents/{id}` → refresh list, show toast

Empty state: centered card with text "No agents yet. Click '＋ New Agent' to create your first one."

**4. API Key Section** (at bottom of page)

- Section title: "API Keys"
- `GET {NEXT_PUBLIC_AGENT_URL}/apikeys` to check status
- If no key: "No API key yet." + "Generate API Key" button
- On generate: `POST {NEXT_PUBLIC_AGENT_URL}/apikeys` → show raw key in a copyable `<code>` block with a "📋 Copy" button
- Warning banner: "⚠️ This key will only be shown once. Copy it now."
- If key exists (on reload): "Key generated on [createdAt date]" + "Regenerate" button (same flow)

---

### `frontend/src/app/agent/[id]/page.tsx`

Agent detail page (client component). Auth-protected.

**Layout sections:**

**1. Header**
- Back button: `← Back to Dashboard`
- Agent name as `<h1>`
- Model name and system prompt preview (truncated to 2 lines with `line-clamp-2`)
- "🔗 Copy Chat URL" button: copies `${window.location.origin}/chat/${agentId}` to clipboard

**2. Analytics Cards** (3 cards in a row, responsive)
- Fetch `GET {NEXT_PUBLIC_AGENT_URL}/agents/{id}/analytics` with Bearer token
- Card 1: "Total Conversations" — `analytics.totalConversations`
- Card 2: "Total Messages" — `analytics.totalMessages`
- Card 3: "Last Activity" — formatted relative time (e.g., "2 hours ago") or "Never"

**3. Conversations List**
- Fetch `GET {NEXT_PUBLIC_CHAT_URL}/conversations/{agentId}` (no auth)
- Each row shows: timestamp, message count badge, first message preview (truncated)
- Clicking a row toggles expansion to show all messages
- When expanded: `GET {NEXT_PUBLIC_CHAT_URL}/conversations/{convId}/messages`
- Messages displayed in chat-bubble style: user messages right-aligned (purple), assistant messages left-aligned (dark gray)
- Empty state: "No conversations yet. Share the chat link to get started."

---

### `frontend/src/app/chat/[agentId]/page.tsx`

**PUBLIC PAGE — zero authentication required.**

This is the embeddable chat widget.

**Layout** (full-height, dark):
- Header bar: agent name fetched from `GET {NEXT_PUBLIC_AGENT_URL}/agents/public/{agentId}`
- Scrollable message area (flex-col, overflow-y-auto)
- Fixed input area at bottom: text input + "Send" button

**State**:
```typescript
const [conversationId, setConversationId] = useState<string | null>(null);
const [messages, setMessages] = useState<{role: string; content: string}[]>([]);
const [input, setInput] = useState("");
const [loading, setLoading] = useState(false);
```

**Send behavior**:
1. Add `{role: "user", content: input}` to messages immediately (optimistic UI)
2. Set `loading = true`, show typing indicator
3. `POST {NEXT_PUBLIC_CHAT_URL}/chat` with `{ agentId, message: input, conversationId }`
4. On success: set `conversationId` from response, add `{role: "assistant", content: reply}` to messages
5. On error: show error bubble from assistant: `"Sorry, something went wrong. Please try again."`
6. Scroll to bottom after every new message (use `useEffect` + `scrollIntoView`)
7. Allow sending with Enter key (not Shift+Enter)

**Message bubbles**:
- User: right-aligned, `bg-[#7c3aed]`, `text-white`, `rounded-2xl rounded-tr-sm`
- Assistant: left-aligned, `bg-[#2a2a2a]`, `text-gray-100`, `rounded-2xl rounded-tl-sm`
- Typing indicator: three animated bouncing dots while `loading` is true

---

### `frontend/Dockerfile`

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN npm install -g pnpm
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
EXPOSE 3000
CMD ["pnpm", "start"]
```

---

## API RESPONSE CONTRACT

Every endpoint must follow this contract — no exceptions:

### Success:
```json
{ "data": { "...": "..." } }
```
Or for lists:
```json
{ "data": [ {...}, {...} ] }
```

### Error:
```json
{ "error": "Human readable message describing what went wrong" }
```

---

## ERROR HANDLING REQUIREMENTS

### Backend (all three services):
- Wrap every DB operation in `try/except/finally` — connection **always** closed in `finally`
- Never expose Python tracebacks or raw exception messages in API responses
- HTTP status codes: `200` (ok), `201` (created), `204` (no content), `400` (bad input), `401` (unauthorized), `404` (not found), `500` (server error)
- Log errors to stdout with `import logging; logger = logging.getLogger(__name__)`

### Frontend:
- Wrap every `fetch` call in `try/catch`
- Show user-friendly error messages via the Toast system
- Show loading spinners on all buttons during async operations
- Use optional chaining `?.` everywhere — never crash on missing data
- Never show raw error objects to users

---

## INTER-SERVICE COMMUNICATION

```
Browser → Frontend (Next.js :3000)
                ↓               ↓               ↓
        Auth :8081       Agent :8082       Chat :8083
                                                ↓
                                        Auth :8081 (API key check)
                                        Agent :8082 (get agent config)
                ↓               ↓               ↓
                    NeonDB (shared Postgres)
                                +
                        OpenRouter LLM API (external)
```

**Inside Docker**: services call each other using Docker service names:
- `http://auth-service:8081`
- `http://agent-service:8082`
- `http://chat-service:8083`

**From browser**: Next.js uses `NEXT_PUBLIC_*` env vars pointing to `localhost`:
- `http://localhost:8081`
- `http://localhost:8082`
- `http://localhost:8083`

Use `httpx.AsyncClient(timeout=5.0)` for all service-to-service calls. Use `async with` context managers.

---

## LLM INTEGRATION DETAILS

In `chat-service/main.py`:

- Use the `openai` Python package with `base_url="https://openrouter.ai/api/v1"`
- The system prompt is always the first message
- Include the last 10 messages for context (so conversations don't get too long)
- Temperature comes from `agent["temperature"]` cast to `float`
- `max_tokens=1024` (reasonable limit for chat responses)
- Fallback on any exception:
  ```python
  except Exception as e:
      logger.error(f"LLM error: {e}")
      reply = "I'm temporarily unavailable. Please try again later."
  ```

---

## README.md (write in project root)

```markdown
# AgentForge — AI Agent Management Platform

A full-stack SaaS platform where users create AI chatbots with custom personalities and embed them on any website.

## Quick Start

### Prerequisites
- Docker & Docker Compose installed
- A NeonDB account (free): https://neon.tech
- An OpenRouter account (free): https://openrouter.ai

### Steps

1. **Clone the repo**
   ```bash
   git clone <repo-url>
   cd ai-agent-platform
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and fill in:
   - `DATABASE_URL` — from NeonDB dashboard (connection string)
   - `JWT_SECRET` — any random 32+ char string (e.g., `openssl rand -hex 32`)
   - `OPENROUTER_API_KEY` — from OpenRouter dashboard

3. **Start all services**
   ```bash
   docker-compose up --build
   ```
   First build takes ~3 minutes. Subsequent starts are fast.

4. **Open the app**
   - Dashboard: http://localhost:3000
   - Auth API: http://localhost:8081
   - Agent API: http://localhost:8082
   - Chat API: http://localhost:8083

## Architecture

```
[Browser]
    │
    ├──── [Next.js Frontend :3000]
    │           │
    │     ┌─────┴──────┬──────────────┐
    │     ▼            ▼              ▼
    │ [Auth :8081] [Agent :8082] [Chat :8083]
    │                                  │
    │              calls               │
    │         ┌────────────────────────┤
    │         ▼            ▼           ▼
    │    [auth-service] [agent-service]
    │
    └──────── All services → [NeonDB Postgres]
                                   +
                           [OpenRouter LLM API]
```

Services communicate over Docker's internal network using service hostnames.

## API Reference

### Auth Service (:8081)
| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | /auth/signup | — | Register, returns JWT |
| POST | /auth/login | — | Login, returns JWT |
| GET | /auth/verify | Bearer token | Validate JWT |
| GET | /auth/verify-apikey | x-api-key header | Validate API key |
| GET | /health | — | Health check |

### Agent Service (:8082)
| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | /agents/models | — | List available LLM models |
| POST | /agents | Bearer token | Create agent |
| GET | /agents | Bearer token | List user's agents |
| PUT | /agents/{id} | Bearer token | Update agent |
| DELETE | /agents/{id} | Bearer token | Delete agent |
| GET | /agents/public/{id} | — | Get agent info (for chat page) |
| GET | /agents/{id}/analytics | Bearer token | Agent analytics |
| POST | /apikeys | Bearer token | Generate/regenerate API key |
| GET | /apikeys | Bearer token | Check API key status |
| GET | /health | — | Health check |

### Chat Service (:8083)
| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | /chat | — or x-api-key | Send message, get AI reply |
| GET | /conversations/{agentId} | — | List agent's conversations |
| GET | /conversations/{convId}/messages | — | Get conversation messages |
| GET | /analytics/{agentId} | — | Agent analytics data |
| GET | /health | — | Health check |

## Embedding the Chat Widget

```html
<iframe
  src="https://yourapp.com/chat/AGENT_ID"
  width="400"
  height="600"
  style="border: none; border-radius: 12px; box-shadow: 0 4px 24px rgba(0,0,0,0.3);"
></iframe>
```

## Programmatic API Usage

```bash
# Send a message via API key
curl -X POST http://localhost:8083/chat \
  -H "Content-Type: application/json" \
  -H "x-api-key: your_api_key_here" \
  -d '{"agentId": "your-agent-id", "message": "Hello!"}'
```

## AI Tools Usage

- **Claude Sonnet**: Architecture design, code generation for all 3 FastAPI services and Next.js frontend, debugging service-to-service communication
- **GitHub Copilot**: Inline completions for boilerplate (psycopg2 queries, Pydantic models)
- **Estimated time saved**: ~25 hours
- **Example helpful prompt**: "Write a FastAPI async dependency that calls another microservice to verify a JWT token using httpx, returns the decoded user payload, and raises HTTP 401 if verification fails"
- **Challenge faced**: FastAPI route ordering — `/agents/public/{id}` must be registered before `/agents/{id}` otherwise FastAPI matches the string "public" as a UUID parameter and returns 422

## Tech Choices

- **Python/FastAPI over Java/Spring Boot**: 10× less boilerplate, async-native, type-safe with Pydantic, excellent for microservices
- **NeonDB**: Free serverless Postgres, no self-hosting needed, connection string works out of the box
- **OpenRouter**: Access to multiple free LLM models with one OpenAI-compatible API — no billing setup required
- **Monorepo with Docker Compose**: Single `docker-compose up` starts everything; easy to develop and demo
- **iframe embed**: Simpler and more portable than Module Federation for the chat widget
```

---

## FINAL CHECKLIST — Do Not Submit Until All of These Pass

Test every item manually before considering the project done:

**Backend:**
- [ ] `docker-compose up --build` starts all 4 services with no errors
- [ ] `GET http://localhost:8081/health` returns `{"status": "ok"}`
- [ ] `GET http://localhost:8082/health` returns `{"status": "ok"}`
- [ ] `GET http://localhost:8083/health` returns `{"status": "ok"}`
- [ ] `POST /auth/signup` creates user and returns JWT
- [ ] `POST /auth/login` returns JWT with correct credentials
- [ ] `POST /auth/login` returns 401 with wrong credentials
- [ ] `GET /auth/verify` validates a real JWT
- [ ] Creating an agent via `POST /agents` saves in DB with correct `user_id`
- [ ] `GET /agents` returns only the current user's agents (not others')
- [ ] `DELETE /agents/{id}` removes the agent; returns 404 if not owned
- [ ] `GET /agents/public/{id}` works without Authorization header
- [ ] Generating an API key via `POST /apikeys` returns raw key; `GET /apikeys` then shows `hasKey: true`
- [ ] `POST /chat` with a valid agentId returns a real AI response (not an error)
- [ ] Webhook fires a POST to `webhook_url` when a new conversation starts
- [ ] Conversation and messages are saved in DB after chat

**Frontend:**
- [ ] `/login` and `/signup` pages work; token saved to localStorage on success
- [ ] `/dashboard` redirects to `/login` if no token
- [ ] Create Agent form submits successfully and new agent appears in list
- [ ] Delete agent with confirmation works
- [ ] `/chat/{agentId}` page loads without login
- [ ] Sending a message in `/chat/{agentId}` shows typing indicator then real AI reply
- [ ] Agent detail page `/agent/{id}` shows analytics and conversation list
- [ ] API key section shows generate / copy / regenerate flow correctly
- [ ] All pages are usable on mobile (375px viewport)

**Code Quality:**
- [ ] `.env` is listed in `.gitignore` and NOT committed
- [ ] No hardcoded secrets or API keys in any source file
- [ ] All DB connections closed in `finally` blocks
- [ ] No unhandled promise rejections or Python exceptions that crash a service
- [ ] README.md complete with setup steps

---

## CRITICAL IMPLEMENTATION NOTES

1. **Write every file in full** — no `# TODO`, no `...rest of code`, no `// implement this`
2. **`load_dotenv()` first** in every Python `main.py`, before any `os.getenv()` calls
3. **Route ordering in agent-service**: define `GET /agents/models` and `GET /agents/public/{id}` BEFORE `GET /agents/{id}` to prevent FastAPI treating "models" and "public" as UUIDs
4. **JWT storage**: use `localStorage` (not cookies) for simplicity
5. **CORS**: `allow_origins=["*"]` on ALL backend services — required for browser fetch to work
6. **psycopg2**: open a new connection per request, always close in `finally`, use `%s` placeholders (not f-strings) for query params
7. **No TypeScript errors**: define proper interfaces; use `as unknown as Type` only as last resort
8. **The `/chat/[agentId]` page must work with zero authentication** — no token, no API key required
9. **Docker internal networking**: inside containers, call `http://auth-service:8081` not `http://localhost:8081`
10. **Frontend env vars**: all browser-side URLs use `process.env.NEXT_PUBLIC_*` — server-only env vars are invisible to the browser
11. **UUID handling**: Python's `uuid.UUID` object must be converted to `str` before JSON serialization
12. **Timestamps**: serialize `datetime` objects as `.isoformat()` strings before returning in JSON
13. **Health checks in docker-compose**: use `condition: service_healthy` in `depends_on` to prevent race conditions on startup
14. **Webhook is fire-and-forget**: wrap in `try/except`, never `await` it in a way that blocks the chat response

---

*Build it. Make it work. Make it clean. Make it yours.*

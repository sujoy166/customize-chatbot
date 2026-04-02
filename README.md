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

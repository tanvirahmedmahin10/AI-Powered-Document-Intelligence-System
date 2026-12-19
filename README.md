# AI-Powered Document Intelligence System

A full-stack MVP for automating financial document ingestion, OCR/text/spreadsheet parsing, AI invoice extraction (Google AI Studio `gemma-4-26b-a4b-it`), financial validation, PDF–PDF & PDF–Excel cross-verification, keyword + semantic search, and manual review.

## Tech Stack
- **Backend (`server/`)**: Node.js, Express 5, TypeScript, Mongoose, Zod, Multer v2, `pdfjs-dist`, `sharp`, `tesseract.js`, `xlsx`, `@google/genai`, BullMQ + Redis (with automatic in-memory fallback).
- **Frontend (`client/`)**: Next.js 15 (App Router), TypeScript, Tailwind CSS, Shadcn-style UI components, Better Auth (MongoDB adapter).
- **Database**: MongoDB.

---

## Quick Start

### 1. Configure Environment Variables
**Backend (`server/.env`)** — add your keys (see `server/.env.example`):
```env
PORT=8000
CORS_ORIGIN=http://localhost:3000
DATABASE_URL=your-mongodb-url
GEMINI_API_KEY=your-google-ai-studio-api-key
GEMINI_MODEL=gemma-4-26b-a4b-it
# Optional: start Redis via `docker compose up -d` and set:
# REDIS_URL=redis://localhost:6379
```

**Frontend (`client/.env.local`)** — copy from `client/.env.example`:
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
DATABASE_URL=your-mongodb-url
BETTER_AUTH_SECRET=any-random-32-character-secret-key
BETTER_AUTH_URL=http://localhost:3000
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 2. Optional: Start Redis for BullMQ
```bash
docker compose up -d
```
*(If you skip this step, the server automatically uses its built-in in-memory async queue.)*

### 3. Run Backend & Frontend
```bash
# Terminal 1 — Backend (http://localhost:8000)
cd server
npm install
npm run dev

# Terminal 2 — Frontend (http://localhost:3000)
cd client
npm install
npm run dev
```

---

## Testing & Evaluation
```bash
cd server
npm test       # Runs Vitest + Supertest + mongodb-memory-server suites
npm run eval   # Runs labeled evaluation dataset and updates docs/EVALUATION_REPORT.md
```

## Deploy to Vercel

Use the repository root so Vercel reads `vercel.json` and builds both services. Leave the Express Output Directory override unset so Vercel packages `server/src/app.ts` with its runtime dependencies.

Set `DATABASE_URL` to the hosted MongoDB URI used by both services. Set `BETTER_AUTH_SECRET` and `GEMINI_API_KEY`, and leave `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` unset for the shared deployment URL. If you use a custom domain, set `BETTER_AUTH_URL` and `CORS_ORIGIN` to its HTTPS origin.

Check `/api/health` after deployment. It should return HTTP 200 with `"database": "connected"`. Vercel caps the total multipart request at 4.5 MB, including the form overhead. The app caps each file at 4 MiB on Vercel and keeps new originals in MongoDB so they can be reprocessed across function invocations.

---

## Key API Endpoints
- `GET /api/health` — Server, MongoDB, queue mode, and AI model status
- `POST /api/documents/upload` — Secure multi-file upload (`PDF`, `JPG`, `PNG`, `TIFF`, `XLSX`, `XLS`, `CSV`)
- `GET /api/documents` & `GET /api/documents/:id` — Status, extracted records, text chunks, history, cross-verifications
- `POST /api/documents/:id/reprocess` — Re-enqueue failed or existing documents
- `PATCH /api/records/:id` — Manual correction with automatic re-validation & audit trail
- `GET /api/search?q=...&mode=keyword|semantic` — Keyword filtering & semantic search
- `GET /api/cross-verify` & `POST /api/cross-verify/run` — PDF–PDF and PDF–Excel cross-verification

---

## Documentation
- [Architecture & Database Schema](docs/ARCHITECTURE.md)
- [Evaluation Report (Measured Metrics)](docs/EVALUATION_REPORT.md)
- [AI Prompts & Disclosure](docs/AI_DISCLOSURE.md)

# Architecture & Database Schema

## System Architecture

```mermaid
flowchart LR
  User["User Browser"] --> Next["Next.js Client (Shadcn UI + Better Auth)"]
  Next -->|Auth API /api/auth/*| Mongo[(MongoDB)]
  Next -->|REST API| Express["Express + TypeScript Server"]
  Express -->|Save UUID files| Disk["server/uploads/"]
  Express -->|Metadata & Queries| Mongo
  Express -->|Enqueue Job| Queue["BullMQ + Redis (or In-Memory Fallback)"]
  Queue --> Worker["Background Processing Pipeline"]
  Worker --> Parsers["PDF (pdfjs-dist) / Image OCR (sharp + tesseract.js) / Excel & CSV (xlsx)"]
  Parsers --> AI["Google AI Studio (gemma-4-26b-a4b-it)"]
  AI --> Validator["Deterministic Validator & PDF-PDF / PDF-Excel Cross-Verifier"]
  Validator --> Indexer["Embeddings (gemini-embedding-001) & Search Index"]
  Indexer --> Mongo
```

## What Redis + BullMQ Does
- **Redis** is a fast in-memory store acting as a job broker.
- **BullMQ** stores slow document jobs (OCR + AI extraction) in Redis so `POST /api/documents/upload` responds immediately with `202 Accepted` while the worker processes files asynchronously with 3 automatic retries and exponential backoff.
- If `REDIS_URL` is not set or Redis is offline, `server/src/modules/processing/queue.service.ts` automatically falls back to an in-process async queue so local development works out of the box.

## MongoDB Collections & Schema

| Collection | Purpose | Key Indexes |
|---|---|---|
| `documents` | Uploaded file metadata, SHA-256 hash, pipeline status, progress, error message | `storedFilename` (unique), `sha256`, `(status, createdAt)` |
| `document_chunks` | Page-by-page PDF/OCR text or per-sheet spreadsheet text (prevents hitting MongoDB's 16 MB limit on 1,000-page PDFs) | `(documentId, chunkIndex)` (unique), `documentId` |
| `extracted_records` | Structured invoice fields (`invoiceNumber`, `invoiceDate`, `supplierName`, `customerName`, `subtotal`, `tax`, `total`, `currency`, `lineItems[]`), `validationIssues[]`, `needsReview`, `manualCorrections[]`, `embedding[]` | `documentId`, `invoiceNumber`, `supplierName`, `needsReview`, compound text index |
| `processing_history` | Audit log of every stage (`upload`, `parsing`, `ai_extracting`, `validating`, `indexing`, `manual_correction`, `reprocess`) and duration | `documentId` |
| `cross_verifications` | PDF–PDF and PDF–Excel/CSV matched invoice pairs and field discrepancies | `(sourceRecordId, targetRecordId)` (unique), `invoiceNumber`, `status` |
| `user`, `session`, `account` | Managed automatically by Better Auth's MongoDB adapter | Managed by Better Auth |

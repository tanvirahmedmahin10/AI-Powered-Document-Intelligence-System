import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { runCrossVerificationForDocument } from '../crossVerify/crossVerify.service.js';
import {
  DocumentChunkModel,
  DocumentModel,
  ProcessingHistoryModel,
} from '../documents/document.model.js';
import { ExtractedRecordModel } from '../records/record.model.js';
import { findDuplicateInvoiceRecord, validateInvoiceFields } from '../records/validator.service.js';
import {
  extractInvoiceWithAI,
  generateEmbedding,
  mapSpreadsheetRowsToInvoices,
  type ExtractedInvoice,
} from './aiExtractor.service.js';
import { parseDocumentFile } from './parsers/index.js';

/**
 * What Redis + BullMQ does here:
 * - Redis is an in-memory data store that acts as a fast message broker.
 * - BullMQ stores document processing jobs (OCR + AI extraction) in Redis so
 *   HTTP uploads return immediately (202 Accepted) while workers process heavy
 *   files asynchronously with automatic retries on failure.
 * - If REDIS_URL is not configured or Redis isn't running locally, this module
 *   automatically falls back to an in-process async queue so development stays frictionless.
 */

const QUEUE_NAME = 'document-processing';

let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;
let redisConn: Redis | null = null;
let queueMode: 'redis-bullmq' | 'in-memory-fallback' = 'in-memory-fallback';

export function getQueueMode(): string {
  return queueMode;
}

async function logHistory(
  documentId: string,
  stage:
    | 'parsing'
    | 'ai_extracting'
    | 'validating'
    | 'cross_verifying'
    | 'indexing'
    | 'reprocess',
  status: 'started' | 'completed' | 'failed',
  message: string,
  durationMs: number | null = null
): Promise<void> {
  await ProcessingHistoryModel.create({ documentId, stage, status, durationMs, message });
}

export async function processDocumentById(documentId: string): Promise<void> {
  const doc = await DocumentModel.findById(documentId).select('+sourceFile');
  if (!doc) return;

  const pipelineStart = Date.now();

  try {
    // 1. PARSING (PDF / OCR / Spreadsheet)
    const parseStart = Date.now();
    await DocumentModel.findByIdAndUpdate(documentId, {
      status: 'parsing',
      progress: 15,
      errorMessage: null,
    });
    await logHistory(documentId, 'parsing', 'started', `Parsing ${doc.fileType.toUpperCase()} file`);

    const input = doc.sourceFile ?? doc.storagePath;
    if (!input) throw new Error('The original file is unavailable. Upload it again to process it.');
    const parsed = await parseDocumentFile(input, doc.fileType).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT' && err.path === doc.storagePath) {
        throw new Error('The original file is unavailable. Upload it again to process it.');
      }
      throw err;
    });

    // Clear previous chunks/records on reprocess
    await Promise.all([
      DocumentChunkModel.deleteMany({ documentId }),
      ExtractedRecordModel.deleteMany({ documentId }),
    ]);

    if (parsed.chunks.length > 0) {
      await DocumentChunkModel.insertMany(
        parsed.chunks.map((c) => ({ ...c, documentId }))
      );
    }

    await DocumentModel.findByIdAndUpdate(documentId, {
      pageCount: parsed.pageCount,
      sheetCount: parsed.sheetCount,
      progress: 40,
    });
    await logHistory(
      documentId,
      'parsing',
      'completed',
      `Extracted ${parsed.chunks.length} chunk(s)`,
      Date.now() - parseStart
    );

    // 2. AI INFORMATION EXTRACTION
    const aiStart = Date.now();
    await DocumentModel.findByIdAndUpdate(documentId, { status: 'ai_extracting', progress: 50 });
    await logHistory(documentId, 'ai_extracting', 'started', 'Extracting structured invoice fields');

    const extractedItems: Array<{
      invoice: ExtractedInvoice;
      sourceRef: { page?: number | null; sheet?: string | null; row?: number | null };
      rawText: string;
    }> = [];

    if (parsed.structuredRows && parsed.structuredRows.length > 0) {
      const mapped = mapSpreadsheetRowsToInvoices(parsed.structuredRows);
      if (mapped.length > 0) {
        for (const m of mapped) {
          extractedItems.push({
            invoice: m.invoice,
            sourceRef: m.sourceRef,
            rawText: JSON.stringify(m.invoice),
          });
        }
      }
    }

    if (extractedItems.length === 0) {
      const combinedText = parsed.chunks.map((c) => c.text).join('\n\n').trim();
      if (!combinedText) {
        throw new Error('No readable text could be extracted from document');
      }
      const invoice = await extractInvoiceWithAI(combinedText);
      extractedItems.push({
        invoice,
        sourceRef: { page: parsed.chunks[0]?.pageNumber ?? 1 },
        rawText: combinedText.slice(0, 4000),
      });
    }

    await logHistory(
      documentId,
      'ai_extracting',
      'completed',
      `Extracted ${extractedItems.length} invoice record(s)`,
      Date.now() - aiStart
    );

    // 3. DATA VALIDATION
    const valStart = Date.now();
    await DocumentModel.findByIdAndUpdate(documentId, { status: 'validating', progress: 75 });

    const createdRecordIds: string[] = [];

    for (const item of extractedItems) {
      const duplicateDoc = await findDuplicateInvoiceRecord({
        invoiceNumber: item.invoice.invoiceNumber,
        supplierName: item.invoice.supplierName,
      });

      const validation = validateInvoiceFields(item.invoice, {
        isDuplicate: Boolean(duplicateDoc),
      });

      const searchableText = [
        item.invoice.invoiceNumber,
        item.invoice.supplierName,
        item.invoice.customerName,
        item.invoice.currency,
        item.invoice.invoiceDate,
        item.invoice.total?.toString(),
        ...item.invoice.lineItems.map((l) => l.description),
      ]
        .filter(Boolean)
        .join(' ');

      const embedding = await generateEmbedding(searchableText || item.rawText);

      const savedRecord = await ExtractedRecordModel.create({
        documentId: doc._id,
        ...item.invoice,
        sourceRef: item.sourceRef,
        validationIssues: validation.validationIssues,
        needsReview: validation.needsReview,
        isDuplicate: Boolean(duplicateDoc),
        duplicateOfRecordId: duplicateDoc?._id ?? null,
        searchableText,
        embedding,
      });

      createdRecordIds.push(savedRecord._id.toString());
    }

    await logHistory(
      documentId,
      'validating',
      'completed',
      `Validated ${createdRecordIds.length} record(s)`,
      Date.now() - valStart
    );

    // 4. CROSS-VERIFICATION & INDEXING
    await DocumentModel.findByIdAndUpdate(documentId, { status: 'indexing', progress: 90 });
    await runCrossVerificationForDocument(documentId);

    await DocumentModel.findByIdAndUpdate(documentId, {
      status: 'completed',
      progress: 100,
      errorMessage: null,
    });
    await logHistory(
      documentId,
      'indexing',
      'completed',
      'Document processing completed',
      Date.now() - pipelineStart
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown processing error';
    await DocumentModel.findByIdAndUpdate(documentId, {
      status: 'failed',
      errorMessage: message,
    });
    await logHistory(
      documentId,
      'parsing',
      'failed',
      message,
      Date.now() - pipelineStart
    );
  }
}

export async function initQueue(): Promise<void> {
  if (!env.REDIS_URL || env.NODE_ENV === 'test') {
    queueMode = 'in-memory-fallback';
    return;
  }

  try {
    redisConn = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      connectTimeout: 2000,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    redisConn.on('error', () => {
      // Handled by try/catch fallback below
    });
    await redisConn.connect();

    bullQueue = new Queue(QUEUE_NAME, {
      connection: redisConn,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });

    bullWorker = new Worker(
      QUEUE_NAME,
      async (job) => {
        const { documentId } = job.data as { documentId: string };
        await processDocumentById(documentId);
      },
      { connection: redisConn.duplicate({ maxRetriesPerRequest: null }), concurrency: 2 }
    );

    queueMode = 'redis-bullmq';
    console.log('BullMQ worker connected to Redis');
  } catch {
    console.warn('Redis unavailable — using in-memory async background queue fallback');
    if (redisConn) {
      redisConn.disconnect();
      redisConn = null;
    }
    bullQueue = null;
    bullWorker = null;
    queueMode = 'in-memory-fallback';
  }
}

export async function enqueueDocumentJob(documentId: string): Promise<string> {
  if (bullQueue) {
    const job = await bullQueue.add('process-document', { documentId });
    const jobId = job.id ?? documentId;
    await DocumentModel.findByIdAndUpdate(documentId, { jobId });
    return jobId;
  }

  const jobId = `local-${Date.now()}-${documentId.slice(-6)}`;
  await DocumentModel.findByIdAndUpdate(documentId, { jobId });

  // On Vercel serverless without Redis, await inline so the function isn't frozen mid-processing
  if (process.env.VERCEL) {
    await processDocumentById(documentId);
  } else {
    setImmediate(() => {
      void processDocumentById(documentId);
    });
  }
  return jobId;
}

export async function closeQueue(): Promise<void> {
  await bullWorker?.close();
  await bullQueue?.close();
  redisConn?.disconnect();
}

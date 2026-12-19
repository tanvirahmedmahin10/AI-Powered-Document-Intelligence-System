import fs from 'node:fs/promises';
import { Router } from 'express';
import { NotFoundError, ValidationError } from '../../middleware/errorHandler.js';
import { createUploadMiddleware } from '../../middleware/upload.js';
import {
  computeFileSha256,
  getFileTypeFromExtension,
  safeUnlink,
  sanitizeFilename,
  verifyMagicBytes,
} from '../../utils/fileSecurity.js';
import { CrossVerificationModel } from '../crossVerify/crossVerify.model.js';
import { enqueueDocumentJob } from '../processing/queue.service.js';
import { ExtractedRecordModel } from '../records/record.model.js';
import {
  DocumentChunkModel,
  DocumentModel,
  ProcessingHistoryModel,
} from './document.model.js';

export function createDocumentsRouter(options?: {
  uploadDir?: string;
  maxFileSizeMb?: number;
  maxFiles?: number;
  autoEnqueue?: boolean;
}): Router {
  const router = Router();
  const upload = createUploadMiddleware(options);
  const autoEnqueue = options?.autoEnqueue ?? true;

  // POST /api/documents/upload
  router.post('/upload', upload.array('files'), async (req, res, next) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const storeInDatabase = Boolean(process.env.VERCEL);
    try {
      if (files.length === 0) {
        throw new ValidationError('No files provided under field "files"');
      }

      const uploaded = [];
      const rejected = [];

      for (const file of files) {
        const safeName = sanitizeFilename(file.originalname);
        const fileType = getFileTypeFromExtension(safeName);

        if (!fileType) {
          await safeUnlink(file.path);
          rejected.push({ originalName: safeName, reason: 'Unsupported file extension' });
          continue;
        }

        const magic = await verifyMagicBytes(file.path, fileType);
        if (!magic.valid) {
          await safeUnlink(file.path);
          rejected.push({ originalName: safeName, reason: magic.reason ?? 'Invalid file signature' });
          continue;
        }

        const sha256 = await computeFileSha256(file.path);
        const isDuplicateFile = Boolean(await DocumentModel.exists({ sha256 }));

        const doc = await DocumentModel.create({
          originalName: safeName,
          storedFilename: file.filename,
          ...(storeInDatabase
            ? { sourceFile: await fs.readFile(file.path) }
            : { storagePath: file.path }),
          mimeType: file.mimetype,
          fileType,
          sizeBytes: file.size,
          sha256,
          status: 'queued',
          progress: 0,
        });

        await ProcessingHistoryModel.create({
          documentId: doc._id,
          stage: 'upload',
          status: 'completed',
          durationMs: 0,
          message: isDuplicateFile
            ? 'Uploaded (duplicate SHA-256) and queued'
            : 'Uploaded and queued for processing',
        });

        let jobId: string | null = null;
        if (autoEnqueue) {
          jobId = await enqueueDocumentJob(doc._id.toString());
        }

        uploaded.push({
          documentId: doc._id.toString(),
          jobId,
          originalName: doc.originalName,
          fileType: doc.fileType,
          sizeBytes: doc.sizeBytes,
          sha256: doc.sha256,
          status: doc.status,
          isDuplicateFile,
        });
      }

      if (uploaded.length === 0 && rejected.length > 0) {
        throw new ValidationError('All uploaded files failed validation', { rejected });
      }

      if (storeInDatabase) await Promise.all(files.map((file) => safeUnlink(file.path)));
      res.status(202).json({
        success: true,
        message: 'Documents accepted for background processing',
        uploaded,
        rejected,
      });
    } catch (err) {
      if (storeInDatabase) await Promise.all(files.map((file) => safeUnlink(file.path)));
      next(err);
    }
  });

  // GET /api/documents
  router.get('/', async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
      const filter: Record<string, unknown> = {};

      if (typeof req.query.status === 'string' && req.query.status) {
        filter.status = req.query.status;
      }
      if (typeof req.query.fileType === 'string' && req.query.fileType) {
        filter.fileType = req.query.fileType;
      }

      const [documents, total] = await Promise.all([
        DocumentModel.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        DocumentModel.countDocuments(filter),
      ]);

      res.json({
        success: true,
        documents,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/documents/:id
  router.get('/:id', async (req, res, next) => {
    try {
      const doc = await DocumentModel.findById(req.params.id).lean();
      if (!doc) throw new NotFoundError('Document not found');

      const [chunks, records, history, crossVerifications] = await Promise.all([
        DocumentChunkModel.find({ documentId: doc._id }).sort({ chunkIndex: 1 }).limit(50).lean(),
        ExtractedRecordModel.find({ documentId: doc._id }).select('-embedding').lean(),
        ProcessingHistoryModel.find({ documentId: doc._id }).sort({ createdAt: -1 }).lean(),
        CrossVerificationModel.find({
          $or: [{ sourceDocumentId: doc._id }, { targetDocumentId: doc._id }],
        }).lean(),
      ]);

      res.json({
        success: true,
        document: doc,
        chunks,
        records,
        history,
        crossVerifications,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/documents/:id/reprocess
  router.post('/:id/reprocess', async (req, res, next) => {
    try {
      const doc = await DocumentModel.findById(req.params.id);
      if (!doc) throw new NotFoundError('Document not found');

      doc.status = 'queued';
      doc.progress = 0;
      doc.errorMessage = null;
      await doc.save();

      await ProcessingHistoryModel.create({
        documentId: doc._id,
        stage: 'reprocess',
        status: 'started',
        durationMs: 0,
        message: 'Re-enqueued document for processing',
      });

      const jobId = autoEnqueue ? await enqueueDocumentJob(doc._id.toString()) : null;

      res.status(202).json({
        success: true,
        message: 'Document re-enqueued',
        documentId: doc._id.toString(),
        jobId,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/documents/:id
  router.delete('/:id', async (req, res, next) => {
    try {
      const doc = await DocumentModel.findById(req.params.id);
      if (!doc) throw new NotFoundError('Document not found');

      await Promise.all([
        DocumentChunkModel.deleteMany({ documentId: doc._id }),
        ExtractedRecordModel.deleteMany({ documentId: doc._id }),
        ProcessingHistoryModel.deleteMany({ documentId: doc._id }),
        CrossVerificationModel.deleteMany({
          $or: [{ sourceDocumentId: doc._id }, { targetDocumentId: doc._id }],
        }),
        DocumentModel.deleteOne({ _id: doc._id }),
      ]);
      await safeUnlink(doc.storagePath);

      res.json({ success: true, deletedId: doc._id.toString() });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/documents (Clear all documents)
  router.delete('/', async (_req, res, next) => {
    try {
      const docs = await DocumentModel.find({}).select('storagePath').lean();
      await Promise.all([
        DocumentChunkModel.deleteMany({}),
        ExtractedRecordModel.deleteMany({}),
        ProcessingHistoryModel.deleteMany({}),
        CrossVerificationModel.deleteMany({}),
        DocumentModel.deleteMany({}),
      ]);
      await Promise.all(docs.map((d) => safeUnlink(d.storagePath)));

      res.json({ success: true, deletedCount: docs.length });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

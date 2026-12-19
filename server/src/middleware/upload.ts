import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { ValidationError } from './errorHandler.js';
import { getFileTypeFromExtension, isAllowedMimeType } from '../utils/fileSecurity.js';

export function createUploadMiddleware(options?: {
  uploadDir?: string;
  maxFileSizeMb?: number;
  maxFiles?: number;
}) {
  const uploadDir = path.resolve(options?.uploadDir ?? env.UPLOAD_DIR);
  const configuredLimit = options?.maxFileSizeMb ?? env.MAX_FILE_SIZE_MB;
  const maxFileSizeMb = process.env.VERCEL ? Math.min(configuredLimit, 4) : configuredLimit;
  const maxFileSizeBytes = Math.round(maxFileSizeMb * 1024 * 1024);
  const maxFiles = options?.maxFiles ?? env.MAX_FILES_PER_BATCH;

  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxFileSizeBytes, files: maxFiles },
    fileFilter: (_req, file, cb) => {
      if (!getFileTypeFromExtension(file.originalname)) {
        cb(new ValidationError(`Unsupported file extension: ${file.originalname}`));
        return;
      }
      if (!isAllowedMimeType(file.mimetype)) {
        cb(new ValidationError(`Unsupported MIME type: ${file.mimetype}`));
        return;
      }
      cb(null, true);
    },
  });
}

import mongoose, { Schema, type Document as MongooseDoc, type Types } from 'mongoose';
import type { SupportedFileType } from '../../utils/fileSecurity.js';

export type DocumentStatus =
  | 'queued'
  | 'parsing'
  | 'ai_extracting'
  | 'validating'
  | 'indexing'
  | 'completed'
  | 'failed';

export interface IDocument extends MongooseDoc {
  originalName: string;
  storedFilename: string;
  storagePath?: string;
  sourceFile?: Buffer;
  mimeType: string;
  fileType: SupportedFileType;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  progress: number;
  pageCount: number | null;
  sheetCount: number | null;
  errorMessage: string | null;
  jobId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
  {
    originalName: { type: String, required: true, trim: true },
    storedFilename: { type: String, required: true, unique: true },
    storagePath: String,
    sourceFile: { type: Buffer, select: false },
    mimeType: { type: String, required: true },
    fileType: {
      type: String,
      required: true,
      enum: ['pdf', 'jpg', 'png', 'tiff', 'xlsx', 'xls', 'csv'],
    },
    sizeBytes: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, index: true },
    status: {
      type: String,
      required: true,
      enum: ['queued', 'parsing', 'ai_extracting', 'validating', 'indexing', 'completed', 'failed'],
      default: 'queued',
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    pageCount: { type: Number, default: null },
    sheetCount: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    jobId: { type: String, default: null },
  },
  { timestamps: true }
);

documentSchema.index({ status: 1, createdAt: -1 });

export interface IDocumentChunk extends MongooseDoc {
  documentId: Types.ObjectId;
  chunkIndex: number;
  pageNumber: number | null;
  sheetName: string | null;
  extractionMethod: 'pdf_text' | 'ocr_tesseract' | 'spreadsheet';
  ocrConfidence: number | null;
  text: string;
  createdAt: Date;
}

const documentChunkSchema = new Schema<IDocumentChunk>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
    chunkIndex: { type: Number, required: true },
    pageNumber: { type: Number, default: null },
    sheetName: { type: String, default: null },
    extractionMethod: {
      type: String,
      required: true,
      enum: ['pdf_text', 'ocr_tesseract', 'spreadsheet'],
    },
    ocrConfidence: { type: Number, default: null },
    text: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

documentChunkSchema.index({ documentId: 1, chunkIndex: 1 }, { unique: true });

export interface IProcessingHistory extends MongooseDoc {
  documentId: Types.ObjectId;
  stage:
    | 'upload'
    | 'parsing'
    | 'ai_extracting'
    | 'validating'
    | 'cross_verifying'
    | 'indexing'
    | 'manual_correction'
    | 'reprocess';
  status: 'started' | 'completed' | 'failed';
  durationMs: number | null;
  message: string;
  createdAt: Date;
}

const processingHistorySchema = new Schema<IProcessingHistory>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
    stage: {
      type: String,
      required: true,
      enum: [
        'upload',
        'parsing',
        'ai_extracting',
        'validating',
        'cross_verifying',
        'indexing',
        'manual_correction',
        'reprocess',
      ],
    },
    status: { type: String, required: true, enum: ['started', 'completed', 'failed'] },
    durationMs: { type: Number, default: null },
    message: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const DocumentModel =
  mongoose.models.Document || mongoose.model<IDocument>('Document', documentSchema);

export const DocumentChunkModel =
  mongoose.models.DocumentChunk ||
  mongoose.model<IDocumentChunk>('DocumentChunk', documentChunkSchema);

export const ProcessingHistoryModel =
  mongoose.models.ProcessingHistory ||
  mongoose.model<IProcessingHistory>('ProcessingHistory', processingHistorySchema);

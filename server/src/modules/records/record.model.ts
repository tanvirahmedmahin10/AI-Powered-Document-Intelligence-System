import mongoose, { Schema, type Document as MongooseDoc, type Types } from 'mongoose';

export interface LineItem {
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface ValidationIssue {
  code: string;
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ManualCorrection {
  field: string;
  previousValue: unknown;
  newValue: unknown;
  correctedAt: Date;
}

export interface IExtractedRecord extends MongooseDoc {
  documentId: Types.ObjectId;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplierName: string | null;
  customerName: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  currency: string | null;
  lineItems: LineItem[];
  sourceRef: { page?: number | null; sheet?: string | null; row?: number | null };
  uncertainFields: string[];
  validationIssues: ValidationIssue[];
  needsReview: boolean;
  isDuplicate: boolean;
  duplicateOfRecordId: Types.ObjectId | null;
  manualCorrections: ManualCorrection[];
  searchableText: string;
  embedding: number[];
  createdAt: Date;
  updatedAt: Date;
}

const extractedRecordSchema = new Schema<IExtractedRecord>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
    invoiceNumber: { type: String, default: null, trim: true, index: true },
    invoiceDate: { type: String, default: null, trim: true },
    supplierName: { type: String, default: null, trim: true, index: true },
    customerName: { type: String, default: null, trim: true },
    subtotal: { type: Number, default: null },
    tax: { type: Number, default: null },
    total: { type: Number, default: null },
    currency: { type: String, default: null, trim: true },
    lineItems: {
      type: [
        {
          _id: false,
          description: { type: String, default: null },
          quantity: { type: Number, default: null },
          unitPrice: { type: Number, default: null },
          amount: { type: Number, default: null },
        },
      ],
      default: [],
    },
    sourceRef: {
      page: { type: Number, default: null },
      sheet: { type: String, default: null },
      row: { type: Number, default: null },
    },
    uncertainFields: { type: [String], default: [] },
    validationIssues: {
      type: [
        {
          _id: false,
          code: { type: String, required: true },
          field: { type: String, required: true },
          severity: { type: String, enum: ['error', 'warning'], required: true },
          message: { type: String, required: true },
        },
      ],
      default: [],
    },
    needsReview: { type: Boolean, default: false, index: true },
    isDuplicate: { type: Boolean, default: false },
    duplicateOfRecordId: { type: Schema.Types.ObjectId, ref: 'ExtractedRecord', default: null },
    manualCorrections: {
      type: [
        {
          _id: false,
          field: { type: String, required: true },
          previousValue: { type: Schema.Types.Mixed, default: null },
          newValue: { type: Schema.Types.Mixed, default: null },
          correctedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    searchableText: { type: String, default: '' },
    embedding: { type: [Number], default: [] },
  },
  { timestamps: true }
);

extractedRecordSchema.index({
  invoiceNumber: 'text',
  supplierName: 'text',
  customerName: 'text',
  searchableText: 'text',
});

export const ExtractedRecordModel =
  mongoose.models.ExtractedRecord ||
  mongoose.model<IExtractedRecord>('ExtractedRecord', extractedRecordSchema);

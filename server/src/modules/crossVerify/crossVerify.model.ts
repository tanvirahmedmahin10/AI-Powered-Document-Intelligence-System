import mongoose, { Schema, type Document as MongooseDoc, type Types } from 'mongoose';

export interface CrossDiscrepancy {
  field: string;
  sourceValue: string | number | null;
  targetValue: string | number | null;
  message: string;
}

export interface ICrossVerification extends MongooseDoc {
  comparisonType: 'pdf_pdf' | 'pdf_excel' | 'other';
  sourceDocumentId: Types.ObjectId;
  targetDocumentId: Types.ObjectId;
  sourceRecordId: Types.ObjectId;
  targetRecordId: Types.ObjectId;
  invoiceNumber: string | null;
  supplierName: string | null;
  status: 'matched' | 'mismatch';
  discrepancies: CrossDiscrepancy[];
  createdAt: Date;
  updatedAt: Date;
}

const crossVerificationSchema = new Schema<ICrossVerification>(
  {
    comparisonType: { type: String, enum: ['pdf_pdf', 'pdf_excel', 'other'], required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
    targetDocumentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
    sourceRecordId: { type: Schema.Types.ObjectId, ref: 'ExtractedRecord', required: true },
    targetRecordId: { type: Schema.Types.ObjectId, ref: 'ExtractedRecord', required: true },
    invoiceNumber: { type: String, default: null, index: true },
    supplierName: { type: String, default: null },
    status: { type: String, enum: ['matched', 'mismatch'], required: true, index: true },
    discrepancies: {
      type: [
        {
          _id: false,
          field: { type: String, required: true },
          sourceValue: { type: Schema.Types.Mixed, default: null },
          targetValue: { type: Schema.Types.Mixed, default: null },
          message: { type: String, required: true },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

crossVerificationSchema.index({ sourceRecordId: 1, targetRecordId: 1 }, { unique: true });

export const CrossVerificationModel =
  mongoose.models.CrossVerification ||
  mongoose.model<ICrossVerification>('CrossVerification', crossVerificationSchema);

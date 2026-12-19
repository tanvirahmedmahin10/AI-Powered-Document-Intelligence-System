import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../middleware/errorHandler.js';
import { runCrossVerificationForDocument } from '../crossVerify/crossVerify.service.js';
import { ProcessingHistoryModel } from '../documents/document.model.js';
import { generateEmbedding } from '../processing/aiExtractor.service.js';
import { ExtractedRecordModel } from './record.model.js';
import { findDuplicateInvoiceRecord, validateInvoiceFields } from './validator.service.js';

const updateRecordSchema = z.object({
  invoiceNumber: z.string().nullable().optional(),
  invoiceDate: z.string().nullable().optional(),
  supplierName: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  subtotal: z.number().finite().nullable().optional(),
  tax: z.number().finite().nullable().optional(),
  total: z.number().finite().nullable().optional(),
  currency: z.string().nullable().optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().nullable(),
        quantity: z.number().finite().nullable(),
        unitPrice: z.number().finite().nullable(),
        amount: z.number().finite().nullable(),
      })
    )
    .optional(),
});

export const recordsRouter = Router();

// GET /api/records
recordsRouter.get('/', async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.needsReview === 'true') filter.needsReview = true;
    if (req.query.needsReview === 'false') filter.needsReview = false;

    const records = await ExtractedRecordModel.find(filter)
      .select('-embedding')
      .populate('documentId', 'originalName fileType status')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ success: true, records });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/records/:id (Manual correction + auto re-validation)
recordsRouter.patch('/:id', async (req, res, next) => {
  try {
    const patch = updateRecordSchema.parse(req.body);
    const record = await ExtractedRecordModel.findById(req.params.id);
    if (!record) throw new NotFoundError('Extracted record not found');

    const changedFields: string[] = [];
    for (const [key, newVal] of Object.entries(patch)) {
      if (newVal === undefined) continue;
      const prevVal = (record as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(prevVal) !== JSON.stringify(newVal)) {
        record.manualCorrections.push({
          field: key,
          previousValue: prevVal,
          newValue: newVal,
          correctedAt: new Date(),
        });
        (record as unknown as Record<string, unknown>)[key] = newVal;
        changedFields.push(key);
      }
    }

    // Clear uncertain flags for manually corrected fields
    record.uncertainFields = record.uncertainFields.filter((f: string) => !changedFields.includes(f));

    // Re-run duplicate detection excluding this record itself
    const duplicateDoc = await findDuplicateInvoiceRecord({
      invoiceNumber: record.invoiceNumber,
      supplierName: record.supplierName,
      excludeRecordId: record._id,
    });
    record.isDuplicate = Boolean(duplicateDoc);
    record.duplicateOfRecordId = duplicateDoc?._id ?? null;

    // Re-run all validation rules
    const validation = validateInvoiceFields(record, { isDuplicate: record.isDuplicate });
    record.validationIssues = validation.validationIssues;
    record.needsReview = validation.needsReview;

    record.searchableText = [
      record.invoiceNumber,
      record.supplierName,
      record.customerName,
      record.currency,
      record.invoiceDate,
      record.total?.toString(),
      ...record.lineItems.map((l: { description: string | null }) => l.description),
    ]
      .filter(Boolean)
      .join(' ');

    const newEmbedding = await generateEmbedding(record.searchableText);
    if (newEmbedding.length > 0) {
      record.embedding = newEmbedding;
    }

    await record.save();

    await ProcessingHistoryModel.create({
      documentId: record.documentId,
      stage: 'manual_correction',
      status: 'completed',
      durationMs: 0,
      message:
        changedFields.length > 0
          ? `Manually updated: ${changedFields.join(', ')}`
          : 'Manual review saved with no field changes',
    });

    await runCrossVerificationForDocument(record.documentId.toString());

    const obj = record.toObject();
    obj.embedding = [];
    res.json({ success: true, record: obj });
  } catch (err) {
    next(err);
  }
});

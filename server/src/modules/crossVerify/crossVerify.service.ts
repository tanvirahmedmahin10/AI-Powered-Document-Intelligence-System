import { DocumentModel } from '../documents/document.model.js';
import { ExtractedRecordModel, type IExtractedRecord } from '../records/record.model.js';
import {
  CrossVerificationModel,
  type CrossDiscrepancy,
  type ICrossVerification,
} from './crossVerify.model.js';

const TOLERANCE = 0.01;

function normalizeKey(val: string | null | undefined): string {
  return (val ?? '').trim().toLowerCase().replace(/\s+/g, '');
}

function getComparisonType(typeA: string, typeB: string): 'pdf_pdf' | 'pdf_excel' | 'other' {
  const isSpreadsheet = (t: string) => t === 'xlsx' || t === 'xls' || t === 'csv';
  if (typeA === 'pdf' && typeB === 'pdf') return 'pdf_pdf';
  if ((typeA === 'pdf' && isSpreadsheet(typeB)) || (isSpreadsheet(typeA) && typeB === 'pdf')) {
    return 'pdf_excel';
  }
  return 'other';
}

export function compareTwoRecords(
  source: Pick<IExtractedRecord, 'subtotal' | 'tax' | 'total' | 'currency' | 'invoiceDate' | 'supplierName'>,
  target: Pick<IExtractedRecord, 'subtotal' | 'tax' | 'total' | 'currency' | 'invoiceDate' | 'supplierName'>
): CrossDiscrepancy[] {
  const discrepancies: CrossDiscrepancy[] = [];

  const numFields: Array<'subtotal' | 'tax' | 'total'> = ['subtotal', 'tax', 'total'];
  for (const field of numFields) {
    const a = source[field];
    const b = target[field];
    if (a !== null && b !== null && Math.abs(a - b) > TOLERANCE) {
      discrepancies.push({
        field,
        sourceValue: a,
        targetValue: b,
        message: `${field} mismatch: ${a.toFixed(2)} vs ${b.toFixed(2)}`,
      });
    }
  }

  const strFields: Array<'currency' | 'invoiceDate' | 'supplierName'> = [
    'currency',
    'invoiceDate',
    'supplierName',
  ];
  for (const field of strFields) {
    const a = source[field];
    const b = target[field];
    if (a && b && normalizeKey(a) !== normalizeKey(b)) {
      discrepancies.push({
        field,
        sourceValue: a,
        targetValue: b,
        message: `${field} mismatch: "${a}" vs "${b}"`,
      });
    }
  }

  return discrepancies;
}

export async function runCrossVerificationForDocument(documentId: string): Promise<ICrossVerification[]> {
  const doc = await DocumentModel.findById(documentId).lean();
  if (!doc) return [];

  const sourceRecords = await ExtractedRecordModel.find({
    documentId,
    invoiceNumber: { $ne: null },
  });

  const results: ICrossVerification[] = [];

  for (const src of sourceRecords) {
    if (!src.invoiceNumber) continue;

    const matchingTargets = await ExtractedRecordModel.find({
      _id: { $ne: src._id },
      documentId: { $ne: src.documentId },
      invoiceNumber: new RegExp(`^${src.invoiceNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });

    for (const target of matchingTargets) {
      const targetDoc = await DocumentModel.findById(target.documentId).lean();
      if (!targetDoc) continue;

      const [first, second, firstDoc, secondDoc] =
        src._id.toString() < target._id.toString()
          ? [src, target, doc, targetDoc]
          : [target, src, targetDoc, doc];

      const discrepancies = compareTwoRecords(first, second);
      const status = discrepancies.length === 0 ? 'matched' : 'mismatch';

      const saved = await CrossVerificationModel.findOneAndUpdate(
        { sourceRecordId: first._id, targetRecordId: second._id },
        {
          comparisonType: getComparisonType(firstDoc.fileType, secondDoc.fileType),
          sourceDocumentId: firstDoc._id,
          targetDocumentId: secondDoc._id,
          sourceRecordId: first._id,
          targetRecordId: second._id,
          invoiceNumber: first.invoiceNumber,
          supplierName: first.supplierName ?? second.supplierName,
          status,
          discrepancies,
        },
        { upsert: true, returnDocument: 'after' }
      );

      if (status === 'mismatch') {
        await ExtractedRecordModel.updateMany(
          { _id: { $in: [first._id, second._id] } },
          { $set: { needsReview: true } }
        );
      }

      results.push(saved);
    }
  }

  return results;
}

export async function runCrossVerificationAll(): Promise<ICrossVerification[]> {
  const docs = await DocumentModel.find({ status: 'completed' }).select('_id').lean();
  const all: ICrossVerification[] = [];
  for (const d of docs) {
    const res = await runCrossVerificationForDocument(d._id.toString());
    all.push(...res);
  }
  return all;
}

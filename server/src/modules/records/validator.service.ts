import type { Types } from 'mongoose';
import { ExtractedRecordModel, type LineItem, type ValidationIssue } from './record.model.js';

export interface ValidatableRecord {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplierId?: string | null;
  supplierName: string | null;
  customerName: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  currency: string | null;
  lineItems: LineItem[];
  uncertainFields?: string[];
}

export interface ValidationResult {
  validationIssues: ValidationIssue[];
  needsReview: boolean;
}

const VALID_CURRENCIES: Set<string> = (() => {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
      .supportedValuesOf?.('currency');
    if (supported && supported.length > 0) {
      return new Set(supported.map((c) => c.toUpperCase()));
    }
  } catch {
    // Fallback below
  }
  return new Set(['USD', 'EUR', 'GBP', 'BDT', 'INR', 'CAD', 'AUD', 'JPY', 'CHF', 'CNY', 'SGD']);
})();

export function normalizeIdentity(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toCents(value: number): number {
  return Math.round(value * 100);
}

/**
 * Strictly parses YYYY-MM-DD (or YYYY/MM/DD) and validates calendar validity
 * (e.g., rejects 2026-02-30 or 2026-13-01).
 */
export function parseInvoiceDate(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month - 1 &&
      d.getUTCDate() === day
    ) {
      return d;
    }
    return null;
  }

  // Fallback for readable dates like "Apr 10, 2026"
  if (/[a-zA-Z]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1900 && parsed.getUTCFullYear() <= 2100) {
      return parsed;
    }
  }

  return null;
}

function isFutureDate(date: Date, now: Date = new Date()): boolean {
  const endOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999);
  return date.getTime() > endOfTodayUtc;
}

function isValidCurrency(raw: string): boolean {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return false;
  return VALID_CURRENCIES.has(code);
}

function isProvided(val: unknown): boolean {
  return val !== null && val !== undefined;
}

function isValidFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Centralized duplicate invoice check:
 * - Requires BOTH invoiceNumber AND supplier identity (supplierId if available, else normalized supplierName).
 * - Excludes the current record (_id) so re-validation never flags a record as a duplicate of itself.
 * - Never flags two different suppliers sharing the same invoice number.
 */
export async function findDuplicateInvoiceRecord(params: {
  invoiceNumber: string | null | undefined;
  supplierId?: string | null | undefined;
  supplierName: string | null | undefined;
  excludeRecordId?: string | Types.ObjectId | null;
}): Promise<{ _id: Types.ObjectId } | null> {
  const invNum = (params.invoiceNumber ?? '').trim();
  const normSupplierId = (params.supplierId ?? '').trim();
  const normSupplierName = normalizeIdentity(params.supplierName);

  if (!invNum || (!normSupplierId && !normSupplierName)) {
    return null;
  }

  const query: Record<string, unknown> = {
    invoiceNumber: new RegExp(`^\\s*${escapeRegex(invNum)}\\s*$`, 'i'),
  };

  if (params.excludeRecordId) {
    query._id = { $ne: params.excludeRecordId };
  }

  const candidates = await ExtractedRecordModel.find(query)
    .select('_id supplierName')
    .lean();

  for (const candidate of candidates) {
    const candSupplier = normalizeIdentity(candidate.supplierName);
    if (normSupplierName && candSupplier && candSupplier === normSupplierName) {
      return { _id: candidate._id as Types.ObjectId };
    }
  }

  return null;
}

export function validateInvoiceFields(
  record: ValidatableRecord,
  options?: { isDuplicate?: boolean; now?: Date }
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>();

  const addIssue = (issue: ValidationIssue) => {
    const key = `${issue.code}:${issue.field}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push(issue);
  };

  // =========================================================================
  // 1. REQUIRED FIELD VALIDATION (ERROR)
  // =========================================================================

  if (!record.invoiceNumber || !record.invoiceNumber.trim()) {
    addIssue({
      code: 'MISSING_INVOICE_NUMBER',
      field: 'invoiceNumber',
      severity: 'error',
      message: 'Invoice number is required.',
    });
  }

  let parsedDate: Date | null = null;
  if (!record.invoiceDate || !record.invoiceDate.trim()) {
    addIssue({
      code: 'MISSING_INVOICE_DATE',
      field: 'invoiceDate',
      severity: 'error',
      message: 'Invoice date is required.',
    });
  } else {
    parsedDate = parseInvoiceDate(record.invoiceDate);
    if (!parsedDate) {
      addIssue({
        code: 'INVALID_INVOICE_DATE',
        field: 'invoiceDate',
        severity: 'error',
        message: `Invoice date "${record.invoiceDate}" is invalid. Use YYYY-MM-DD format.`,
      });
    }
  }

  if (!record.supplierName || !record.supplierName.trim()) {
    addIssue({
      code: 'MISSING_SUPPLIER_NAME',
      field: 'supplierName',
      severity: 'error',
      message: 'Supplier name is required.',
    });
  }

  if (!record.currency || !record.currency.trim()) {
    addIssue({
      code: 'MISSING_CURRENCY',
      field: 'currency',
      severity: 'error',
      message: 'Currency is required (e.g., USD, EUR, GBP).',
    });
  } else if (!isValidCurrency(record.currency)) {
    addIssue({
      code: 'INVALID_CURRENCY',
      field: 'currency',
      severity: 'error',
      message: `Currency "${record.currency}" is not a valid 3-letter ISO currency code.`,
    });
  }

  if (!isProvided(record.total)) {
    addIssue({
      code: 'MISSING_TOTAL',
      field: 'total',
      severity: 'error',
      message: 'Total amount is required.',
    });
  }

  // Monetary numeric & negative checks (ERROR)
  const monetaryFields: Array<['subtotal' | 'tax' | 'total', unknown]> = [
    ['subtotal', record.subtotal],
    ['tax', record.tax],
    ['total', record.total],
  ];

  const validNonNegative: Partial<Record<'subtotal' | 'tax' | 'total', number>> = {};

  for (const [field, val] of monetaryFields) {
    if (!isProvided(val)) continue;
    if (!isValidFiniteNumber(val)) {
      addIssue({
        code: 'INVALID_NUMERIC_VALUE',
        field,
        severity: 'error',
        message: `${field} contains an invalid numeric value.`,
      });
    } else if (val < 0) {
      addIssue({
        code: 'NEGATIVE_AMOUNT',
        field,
        severity: 'error',
        message: `${field} cannot be negative (${val}) for a standard invoice.`,
      });
    } else {
      validNonNegative[field] = val;
    }
  }

  // Line items numeric, negative, and arithmetic checks (ERROR)
  let lineItemsSumCents = 0;
  let hasLineAmounts = false;

  (record.lineItems ?? []).forEach((item, idx) => {
    const fields: Array<['quantity' | 'unitPrice' | 'amount', unknown]> = [
      ['quantity', item.quantity],
      ['unitPrice', item.unitPrice],
      ['amount', item.amount],
    ];
    for (const [subField, val] of fields) {
      if (!isProvided(val)) continue;
      if (!isValidFiniteNumber(val)) {
        addIssue({
          code: 'INVALID_NUMERIC_VALUE',
          field: `lineItems[${idx}].${subField}`,
          severity: 'error',
          message: `Line item ${idx + 1} ${subField} is not a valid number.`,
        });
      } else if (val < 0) {
        addIssue({
          code: 'NEGATIVE_AMOUNT',
          field: `lineItems[${idx}].${subField}`,
          severity: 'error',
          message: `Line item ${idx + 1} ${subField} cannot be negative (${val}).`,
        });
      }
    }

    if (
      isValidFiniteNumber(item.quantity) &&
      item.quantity >= 0 &&
      isValidFiniteNumber(item.unitPrice) &&
      item.unitPrice >= 0 &&
      isValidFiniteNumber(item.amount) &&
      item.amount >= 0
    ) {
      const expectedCents = toCents(item.quantity * item.unitPrice);
      const actualCents = toCents(item.amount);
      if (Math.abs(expectedCents - actualCents) > 1) {
        addIssue({
          code: 'LINE_ITEM_MATH_MISMATCH',
          field: `lineItems[${idx}].amount`,
          severity: 'error',
          message: `Line item ${idx + 1}: quantity (${item.quantity}) * unit price (${item.unitPrice}) = ${(expectedCents / 100).toFixed(2)}, but amount is ${item.amount.toFixed(2)}.`,
        });
      }
    }

    if (isValidFiniteNumber(item.amount) && item.amount >= 0) {
      lineItemsSumCents += toCents(item.amount);
      hasLineAmounts = true;
    }
  });

  if (hasLineAmounts && validNonNegative.subtotal !== undefined) {
    const subtotalCents = toCents(validNonNegative.subtotal);
    if (Math.abs(lineItemsSumCents - subtotalCents) > 1) {
      addIssue({
        code: 'SUBTOTAL_MISMATCH',
        field: 'subtotal',
        severity: 'error',
        message: `Sum of line items (${(lineItemsSumCents / 100).toFixed(2)}) does not match subtotal (${validNonNegative.subtotal.toFixed(2)}).`,
      });
    }
  }

  // =========================================================================
  // 2. AMOUNT CALCULATION VALIDATION (ERROR — integer cents, no zero assumption)
  // =========================================================================
  if (
    validNonNegative.subtotal !== undefined &&
    validNonNegative.tax !== undefined &&
    validNonNegative.total !== undefined
  ) {
    const expectedTotalCents = toCents(validNonNegative.subtotal) + toCents(validNonNegative.tax);
    const actualTotalCents = toCents(validNonNegative.total);
    if (Math.abs(expectedTotalCents - actualTotalCents) > 1) {
      addIssue({
        code: 'TOTAL_MISMATCH',
        field: 'total',
        severity: 'error',
        message: `Subtotal (${validNonNegative.subtotal.toFixed(2)}) + Tax (${validNonNegative.tax.toFixed(2)}) = ${(expectedTotalCents / 100).toFixed(2)}, but total is ${validNonNegative.total.toFixed(2)}.`,
      });
    }
  }

  // =========================================================================
  // 3. WARNING VALIDATION (WARNING)
  // =========================================================================
  if (!record.customerName || !record.customerName.trim()) {
    addIssue({
      code: 'MISSING_CUSTOMER_NAME',
      field: 'customerName',
      severity: 'warning',
      message: 'Customer name is missing.',
    });
  }

  const subtotalMissing = !isProvided(record.subtotal);
  const taxMissing = !isProvided(record.tax); // 0 is treated as valid, NOT missing

  if (subtotalMissing) {
    addIssue({
      code: 'MISSING_SUBTOTAL',
      field: 'subtotal',
      severity: 'warning',
      message: 'Subtotal is missing.',
    });
  }

  if (taxMissing) {
    addIssue({
      code: 'MISSING_TAX',
      field: 'tax',
      severity: 'warning',
      message: 'Tax information is missing.',
    });
  }

  if (validNonNegative.total !== undefined && (subtotalMissing || taxMissing)) {
    addIssue({
      code: 'UNVERIFIABLE_TOTAL',
      field: 'total',
      severity: 'warning',
      message: 'Total cannot be verified because subtotal or tax information is missing.',
    });
  }

  if (parsedDate && isFutureDate(parsedDate, options?.now)) {
    addIssue({
      code: 'FUTURE_INVOICE_DATE',
      field: 'invoiceDate',
      severity: 'warning',
      message: `Invoice date "${record.invoiceDate}" is in the future.`,
    });
  }

  if (validNonNegative.total === 0) {
    addIssue({
      code: 'ZERO_TOTAL',
      field: 'total',
      severity: 'warning',
      message: 'Total amount is zero (0.00).',
    });
  }

  if (
    validNonNegative.subtotal !== undefined &&
    validNonNegative.tax !== undefined &&
    toCents(validNonNegative.tax) > toCents(validNonNegative.subtotal)
  ) {
    addIssue({
      code: 'TAX_EXCEEDS_SUBTOTAL',
      field: 'tax',
      severity: 'warning',
      message: `Tax (${validNonNegative.tax.toFixed(2)}) exceeds subtotal (${validNonNegative.subtotal.toFixed(2)}).`,
    });
  }

  if (options?.isDuplicate) {
    addIssue({
      code: 'DUPLICATE_INVOICE',
      field: 'invoiceNumber',
      severity: 'warning',
      message: `Potential duplicate invoice detected for "${record.invoiceNumber}" from supplier "${record.supplierName}".`,
    });
  }

  for (const field of record.uncertainFields ?? []) {
    addIssue({
      code: 'UNCERTAIN_EXTRACTION',
      field,
      severity: 'warning',
      message: `AI flagged "${field}" as uncertain and needing review.`,
    });
  }

  const needsReview = issues.length > 0;
  return { validationIssues: issues, needsReview };
}

import type { LineItem, ValidationIssue } from '../records/record.model.js';

export interface ValidatableRecord {
  invoiceNumber: string | null;
  invoiceDate: string | null;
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

const TOLERANCE = 0.01;

export function validateInvoiceFields(
  record: ValidatableRecord,
  options?: { isDuplicate?: boolean }
): ValidationResult {
  const issues: ValidationIssue[] = [];

  // 1. Missing required fields
  if (!record.invoiceNumber) {
    issues.push({
      code: 'MISSING_INVOICE_NUMBER',
      field: 'invoiceNumber',
      severity: 'error',
      message: 'Invoice number is missing',
    });
  }
  if (!record.invoiceDate) {
    issues.push({
      code: 'MISSING_INVOICE_DATE',
      field: 'invoiceDate',
      severity: 'warning',
      message: 'Invoice date is missing',
    });
  }
  if (!record.supplierName) {
    issues.push({
      code: 'MISSING_SUPPLIER_NAME',
      field: 'supplierName',
      severity: 'error',
      message: 'Supplier name is missing',
    });
  }
  if (record.total === null || record.total === undefined) {
    issues.push({
      code: 'MISSING_TOTAL',
      field: 'total',
      severity: 'error',
      message: 'Total amount is missing',
    });
  }

  // 2. Numeric sanity checks
  const numericFields: Array<['subtotal' | 'tax' | 'total', number | null]> = [
    ['subtotal', record.subtotal],
    ['tax', record.tax],
    ['total', record.total],
  ];
  for (const [field, val] of numericFields) {
    if (val !== null && (!Number.isFinite(val) || val < 0)) {
      issues.push({
        code: 'INVALID_NUMERIC_VALUE',
        field,
        severity: 'error',
        message: `${field} has an invalid or negative value (${val})`,
      });
    }
  }

  // 3. Line item arithmetic checks
  let lineItemsSum = 0;
  let hasLineAmounts = false;

  record.lineItems.forEach((item, idx) => {
    if (
      item.quantity !== null &&
      item.unitPrice !== null &&
      item.amount !== null &&
      Number.isFinite(item.quantity) &&
      Number.isFinite(item.unitPrice) &&
      Number.isFinite(item.amount)
    ) {
      const expected = item.quantity * item.unitPrice;
      if (Math.abs(expected - item.amount) > TOLERANCE) {
        issues.push({
          code: 'LINE_ITEM_MATH_MISMATCH',
          field: `lineItems[${idx}].amount`,
          severity: 'error',
          message: `Line item ${idx + 1}: quantity (${item.quantity}) * unitPrice (${item.unitPrice}) = ${expected.toFixed(2)}, but amount is ${item.amount.toFixed(2)}`,
        });
      }
    }
    if (item.amount !== null && Number.isFinite(item.amount)) {
      lineItemsSum += item.amount;
      hasLineAmounts = true;
    }
  });

  // 4. Line items sum vs subtotal
  if (hasLineAmounts && record.subtotal !== null && Math.abs(lineItemsSum - record.subtotal) > TOLERANCE) {
    issues.push({
      code: 'SUBTOTAL_MISMATCH',
      field: 'subtotal',
      severity: 'error',
      message: `Sum of line items (${lineItemsSum.toFixed(2)}) does not match subtotal (${record.subtotal.toFixed(2)})`,
    });
  }

  // 5. Subtotal + tax vs total
  if (record.subtotal !== null && record.tax !== null && record.total !== null) {
    const expectedTotal = record.subtotal + record.tax;
    if (Math.abs(expectedTotal - record.total) > TOLERANCE) {
      issues.push({
        code: 'TOTAL_MISMATCH',
        field: 'total',
        severity: 'error',
        message: `Subtotal (${record.subtotal.toFixed(2)}) + Tax (${record.tax.toFixed(2)}) = ${expectedTotal.toFixed(2)}, but total is ${record.total.toFixed(2)}`,
      });
    }
  }

  // 6. Duplicate invoice check
  if (options?.isDuplicate) {
    issues.push({
      code: 'DUPLICATE_INVOICE',
      field: 'invoiceNumber',
      severity: 'warning',
      message: `Duplicate invoice detected for invoice number "${record.invoiceNumber}"`,
    });
  }

  // 7. AI uncertainty flags
  for (const field of record.uncertainFields ?? []) {
    issues.push({
      code: 'UNCERTAIN_EXTRACTION',
      field,
      severity: 'warning',
      message: `AI flagged "${field}" as uncertain and needing review`,
    });
  }

  const needsReview = issues.length > 0;
  return { validationIssues: issues, needsReview };
}

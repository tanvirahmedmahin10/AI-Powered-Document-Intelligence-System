import { describe, expect, it } from 'vitest';
import { compareTwoRecords } from '../src/modules/crossVerify/crossVerify.service.js';
import {
  fallbackHeuristicExtract,
  mapSpreadsheetRowsToInvoices,
  parseJsonFromModelOutput,
} from '../src/modules/processing/aiExtractor.service.js';
import { validateInvoiceFields } from '../src/modules/records/validator.service.js';

describe('AI Extraction parsing & fallback', () => {
  it('parses markdown-fenced JSON and keeps missing fields null without hallucinating', () => {
    const raw = '```json\n{"invoiceNumber":"INV-42","invoiceDate":null,"supplierName":"Acme","customerName":null,"subtotal":100,"tax":10,"total":110,"currency":"USD","lineItems":[],"uncertainFields":["invoiceDate"]}\n```';
    const parsed = parseJsonFromModelOutput(raw);
    expect(parsed.invoiceNumber).toBe('INV-42');
    expect(parsed.invoiceDate).toBeNull();
    expect(parsed.uncertainFields).toEqual(['invoiceDate']);
  });

  it('extracts fields heuristically when API key is not configured', () => {
    const text = 'Invoice Number: INV-900\nDate: 2026-03-10\nSupplier: CloudCo\nSubtotal: 400.00\nTax: 40.00\nTotal: 440.00 USD';
    const res = fallbackHeuristicExtract(text);
    expect(res.invoiceNumber).toBe('INV-900');
    expect(res.supplierName).toBe('CloudCo');
    expect(res.subtotal).toBe(400);
    expect(res.tax).toBe(40);
    expect(res.total).toBe(440);
    expect(res.currency).toBe('USD');
  });

  it('maps structured spreadsheet rows to invoices', () => {
    const mapped = mapSpreadsheetRowsToInvoices([
      {
        sheet: 'Invoices',
        row: 2,
        data: { invoiceNumber: 'INV-7', vendor: 'Alpha', subtotal: 50, tax: 5, total: 55, currency: 'EUR' },
      },
    ]);
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.invoice.supplierName).toBe('Alpha');
    expect(mapped[0]?.sourceRef).toEqual({ sheet: 'Invoices', row: 2 });
  });
});

describe('Data validation & cross-verification rules', () => {
  it('passes a mathematically consistent invoice including floating-point decimals and zero tax', () => {
    const result = validateInvoiceFields(
      {
        invoiceNumber: 'INV-100',
        invoiceDate: '2026-01-10',
        supplierName: 'Acme Corp',
        customerName: 'Beta LLC',
        subtotal: 0.2,
        tax: 0.1,
        total: 0.3, // classic IEEE-754 0.2 + 0.1 = 0.30000000000000004
        currency: 'USD',
        lineItems: [{ description: 'Item', quantity: 1, unitPrice: 0.2, amount: 0.2 }],
      },
      { now: new Date('2026-06-01T00:00:00Z') }
    );
    expect(result.needsReview).toBe(false);
    expect(result.validationIssues).toHaveLength(0);

    // Zero tax is valid and must NOT trigger MISSING_TAX or UNVERIFIABLE_TOTAL
    const zeroTax = validateInvoiceFields(
      {
        invoiceNumber: 'INV-101',
        invoiceDate: '2026-01-10',
        supplierName: 'Acme Corp',
        customerName: 'Beta LLC',
        subtotal: 100,
        tax: 0,
        total: 100,
        currency: 'USD',
        lineItems: [],
      },
      { now: new Date('2026-06-01T00:00:00Z') }
    );
    expect(zeroTax.needsReview).toBe(false);
    expect(zeroTax.validationIssues).toHaveLength(0);
  });

  it('flags required field errors, invalid date/currency, negative amounts, and math mismatches', () => {
    const result = validateInvoiceFields({
      invoiceNumber: null,
      invoiceDate: '2026-02-31', // invalid calendar date
      supplierName: '',
      customerName: 'Beta LLC',
      subtotal: -50,
      tax: 10,
      total: 150,
      currency: 'ZZZ', // invalid ISO currency
      lineItems: [{ description: 'Widget', quantity: 2, unitPrice: 40, amount: 90 }],
    });

    const errorCodes = result.validationIssues
      .filter((i) => i.severity === 'error')
      .map((i) => i.code);

    expect(result.needsReview).toBe(true);
    expect(errorCodes).toContain('MISSING_INVOICE_NUMBER');
    expect(errorCodes).toContain('INVALID_INVOICE_DATE');
    expect(errorCodes).toContain('MISSING_SUPPLIER_NAME');
    expect(errorCodes).toContain('INVALID_CURRENCY');
    expect(errorCodes).toContain('NEGATIVE_AMOUNT');
    expect(errorCodes).toContain('LINE_ITEM_MATH_MISMATCH');
  });

  it('flags warnings for missing customer/subtotal/tax, future date, zero total, tax > subtotal, and unverifiable total', () => {
    const missingParts = validateInvoiceFields(
      {
        invoiceNumber: 'INV-200',
        invoiceDate: '2027-05-01',
        supplierName: 'Acme Corp',
        customerName: null,
        subtotal: null,
        tax: null,
        total: 0,
        currency: 'USD',
        lineItems: [],
      },
      { isDuplicate: true, now: new Date('2026-06-01T00:00:00Z') }
    );

    const warnCodes = missingParts.validationIssues
      .filter((i) => i.severity === 'warning')
      .map((i) => i.code);

    expect(missingParts.needsReview).toBe(true);
    expect(warnCodes).toContain('MISSING_CUSTOMER_NAME');
    expect(warnCodes).toContain('MISSING_SUBTOTAL');
    expect(warnCodes).toContain('MISSING_TAX');
    expect(warnCodes).toContain('UNVERIFIABLE_TOTAL');
    expect(warnCodes).toContain('FUTURE_INVOICE_DATE');
    expect(warnCodes).toContain('ZERO_TOTAL');
    expect(warnCodes).toContain('DUPLICATE_INVOICE');
    // Missing subtotal/tax must NOT be assumed as zero for TOTAL_MISMATCH
    expect(missingParts.validationIssues.map((i) => i.code)).not.toContain('TOTAL_MISMATCH');

    const highTax = validateInvoiceFields(
      {
        invoiceNumber: 'INV-201',
        invoiceDate: '2026-01-10',
        supplierName: 'Acme Corp',
        customerName: 'Beta LLC',
        subtotal: 50,
        tax: 60,
        total: 110,
        currency: 'USD',
        lineItems: [],
      },
      { now: new Date('2026-06-01T00:00:00Z') }
    );
    expect(highTax.validationIssues.map((i) => i.code)).toContain('TAX_EXCEEDS_SUBTOTAL');
  });

  it('detects discrepancies between PDF and Excel invoice records', () => {
    const diffs = compareTwoRecords(
      { subtotal: 100, tax: 10, total: 110, currency: 'USD', invoiceDate: '2026-01-10', supplierName: 'Acme' },
      { subtotal: 100, tax: 15, total: 115, currency: 'USD', invoiceDate: '2026-01-10', supplierName: 'Acme' }
    );
    expect(diffs.map((d) => d.field)).toEqual(['tax', 'total']);
  });
});

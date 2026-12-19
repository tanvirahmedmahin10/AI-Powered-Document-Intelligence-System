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
  it('passes a mathematically consistent invoice with no issues', () => {
    const result = validateInvoiceFields({
      invoiceNumber: 'INV-100',
      invoiceDate: '2026-01-10',
      supplierName: 'Acme Corp',
      customerName: 'Beta LLC',
      subtotal: 200,
      tax: 20,
      total: 220,
      currency: 'USD',
      lineItems: [{ description: 'Service', quantity: 2, unitPrice: 100, amount: 200 }],
    });
    expect(result.needsReview).toBe(false);
    expect(result.validationIssues).toHaveLength(0);
  });

  it('flags missing fields, math mismatches, duplicates, and uncertain fields', () => {
    const result = validateInvoiceFields(
      {
        invoiceNumber: null,
        invoiceDate: null,
        supplierName: 'Acme',
        customerName: null,
        subtotal: 100,
        tax: 10,
        total: 150, // mismatch!
        currency: 'USD',
        lineItems: [{ description: 'Widget', quantity: 2, unitPrice: 40, amount: 90 }], // mismatch!
        uncertainFields: ['tax'],
      },
      { isDuplicate: true }
    );

    const codes = result.validationIssues.map((i) => i.code);
    expect(result.needsReview).toBe(true);
    expect(codes).toContain('MISSING_INVOICE_NUMBER');
    expect(codes).toContain('LINE_ITEM_MATH_MISMATCH');
    expect(codes).toContain('SUBTOTAL_MISMATCH');
    expect(codes).toContain('TOTAL_MISMATCH');
    expect(codes).toContain('DUPLICATE_INVOICE');
    expect(codes).toContain('UNCERTAIN_EXTRACTION');
  });

  it('detects discrepancies between PDF and Excel invoice records', () => {
    const diffs = compareTwoRecords(
      { subtotal: 100, tax: 10, total: 110, currency: 'USD', invoiceDate: '2026-01-10', supplierName: 'Acme' },
      { subtotal: 100, tax: 15, total: 115, currency: 'USD', invoiceDate: '2026-01-10', supplierName: 'Acme' }
    );
    expect(diffs.map((d) => d.field)).toEqual(['tax', 'total']);
  });
});

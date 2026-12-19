import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseDocumentFile } from '../src/modules/processing/parsers/index.js';
import { buildMinimalPdf } from '../eval/pdfHelper.js';

describe('Document processing pipelines (PDF, OCR, Excel, CSV, Corrupted)', () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'doc-intel-parsers-'));
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('extracts text page-by-page from a digital PDF', async () => {
    const pdfPath = path.join(tmpDir, 'invoice.pdf');
    await fs.writeFile(
      pdfPath,
      buildMinimalPdf(['Invoice Number: INV-1001', 'Supplier: Acme Corp', 'Total: 110.00 USD'])
    );

    const result = await parseDocumentFile(pdfPath, 'pdf');
    expect(result.pageCount).toBe(1);
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.text).toContain('INV-1001');
    expect(result.chunks[0]?.text).toContain('Acme Corp');
  });

  it('parses multi-sheet XLSX and CSV spreadsheets with row provenance', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        { invoiceNumber: 'INV-2001', supplier: 'Globex', subtotal: 200, tax: 20, total: 220, currency: 'USD' },
      ]),
      'Q1'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        { invoiceNumber: 'INV-2002', supplier: 'Initech', subtotal: 300, tax: 30, total: 330, currency: 'USD' },
      ]),
      'Q2'
    );

    const xlsxPath = path.join(tmpDir, 'ledger.xlsx');
    XLSX.writeFile(wb, xlsxPath);

    const xlsxRes = await parseDocumentFile(xlsxPath, 'xlsx');
    expect(xlsxRes.sheetCount).toBe(2);
    expect(xlsxRes.chunks).toHaveLength(2);
    expect(xlsxRes.structuredRows).toHaveLength(2);
    expect(xlsxRes.structuredRows?.[1]?.sheet).toBe('Q2');

    const csvPath = path.join(tmpDir, 'invoices.csv');
    await fs.writeFile(csvPath, 'invoiceNumber,supplier,total\nINV-3001,Stark,500\n');
    const csvRes = await parseDocumentFile(csvPath, 'csv');
    expect(csvRes.structuredRows).toHaveLength(1);
    expect(csvRes.chunks[0]?.text).toContain('INV-3001');
  });

  it('preprocesses and OCRs a PNG invoice image with tesseract.js', async () => {
    const svg = `<svg width="800" height="220" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="white"/>
      <text x="40" y="80" font-size="36" font-family="Arial" fill="black">INVOICE INV-888</text>
      <text x="40" y="150" font-size="36" font-family="Arial" fill="black">TOTAL 250.00 USD</text>
    </svg>`;
    const pngPath = path.join(tmpDir, 'receipt.png');
    await sharp(Buffer.from(svg)).png().toFile(pngPath);

    const res = await parseDocumentFile(pngPath, 'png');
    expect(res.pageCount).toBe(1);
    expect(res.chunks[0]?.extractionMethod).toBe('ocr_tesseract');
    expect(res.chunks[0]?.text.toUpperCase()).toContain('888');
  });

  it('rejects corrupted PDF and corrupted image files cleanly', async () => {
    const badPdf = path.join(tmpDir, 'corrupt.pdf');
    await fs.writeFile(badPdf, Buffer.from('%PDF-1.4\ncorrupted-garbage-bytes'));
    await expect(parseDocumentFile(badPdf, 'pdf')).rejects.toThrow();

    const badImg = path.join(tmpDir, 'corrupt.png');
    await fs.writeFile(badImg, Buffer.from('not-a-valid-png'));
    await expect(parseDocumentFile(badImg, 'png')).rejects.toThrow();
  });
});

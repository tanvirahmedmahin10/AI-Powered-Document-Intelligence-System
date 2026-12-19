import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as XLSX from 'xlsx';
import { buildMinimalPdf } from './pdfHelper.js';

async function main() {
  const dir = path.resolve(process.cwd(), '../demo-docs');
  await fs.mkdir(dir, { recursive: true });

  // 1. Clean digital PDF invoice
  await fs.writeFile(
    path.join(dir, '01-valid-invoice.pdf'),
    buildMinimalPdf([
      'INVOICE',
      'Invoice Number: INV-2026-101',
      'Invoice Date: 2026-04-10',
      'Supplier: Acme Cloud Services',
      'Customer: Horizon Retail Ltd',
      'Item: Cloud Hosting Plan - Qty 2 x 500.00 = 1000.00',
      'Subtotal: 1000.00',
      'Tax: 100.00',
      'Total: 1100.00 USD',
    ])
  );

  // 2. Digital PDF with intentional math error (500 + 50 != 600) + Excel mismatch
  await fs.writeFile(
    path.join(dir, '02-math-error-invoice.pdf'),
    buildMinimalPdf([
      'INVOICE',
      'Invoice Number: INV-2026-102',
      'Invoice Date: 2026-04-12',
      'Supplier: Orion Logistics',
      'Customer: Horizon Retail Ltd',
      'Item: Freight Delivery - Qty 1 x 500.00 = 500.00',
      'Subtotal: 500.00',
      'Tax: 50.00',
      'Total: 600.00 USD',
    ])
  );

  // 3. Multi-sheet Excel workbook (matches INV-2026-101, mismatches INV-2026-102)
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        invoiceNumber: 'INV-2026-101',
        invoiceDate: '2026-04-10',
        supplierName: 'Acme Cloud Services',
        customerName: 'Horizon Retail Ltd',
        subtotal: 1000,
        tax: 100,
        total: 1100,
        currency: 'USD',
      },
      {
        invoiceNumber: 'INV-2026-102',
        invoiceDate: '2026-04-12',
        supplierName: 'Orion Logistics',
        customerName: 'Horizon Retail Ltd',
        subtotal: 500,
        tax: 50,
        total: 550,
        currency: 'USD',
      },
    ]),
    'Q1_Invoices'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        invoiceNumber: 'INV-2026-103',
        invoiceDate: '2026-04-15',
        supplierName: 'Nova Design Studio',
        customerName: 'Horizon Retail Ltd',
        subtotal: 800,
        tax: 80,
        total: 880,
        currency: 'EUR',
      },
    ]),
    'Q2_Invoices'
  );
  XLSX.writeFile(wb, path.join(dir, '03-ledger-cross-verify.xlsx'));

  // 4. CSV export
  await fs.writeFile(
    path.join(dir, '04-export.csv'),
    [
      'invoiceNumber,invoiceDate,supplierName,customerName,subtotal,tax,total,currency',
      'INV-2026-104,2026-04-16,Globex Corp,Horizon Retail Ltd,300,30,330,USD',
      'INV-2026-105,2026-04-17,Initech LLC,Horizon Retail Ltd,450,45,495,GBP',
    ].join('\n') + '\n'
  );

  // 5. Scanned PNG receipt for OCR
  const svg = `<svg width="920" height="420" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="white"/>
    <text x="40" y="60" font-size="30" font-family="Arial" fill="black">RECEIPT</text>
    <text x="40" y="115" font-size="26" font-family="Arial" fill="black">Invoice Number: INV-2026-106</text>
    <text x="40" y="165" font-size="26" font-family="Arial" fill="black">Date: 2026-04-18</text>
    <text x="40" y="215" font-size="26" font-family="Arial" fill="black">Supplier: Stark Hardware</text>
    <text x="40" y="265" font-size="26" font-family="Arial" fill="black">Subtotal: 200.00</text>
    <text x="40" y="315" font-size="26" font-family="Arial" fill="black">Tax: 20.00</text>
    <text x="40" y="365" font-size="26" font-family="Arial" fill="black">Total: 220.00 USD</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path.join(dir, '05-scanned-receipt.png'));

  // 6. Corrupted PDF (valid header, broken body)
  await fs.writeFile(
    path.join(dir, '06-corrupted-invoice.pdf'),
    Buffer.from('%PDF-1.4\nCORRUPTED_BINARY_STREAM_DATA_FOR_FAILURE_TEST')
  );

  console.log('Generated 6 demo documents in:', dir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

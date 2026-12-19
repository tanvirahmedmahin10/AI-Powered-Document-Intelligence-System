import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import * as XLSX from 'xlsx';
import {
  extractInvoiceWithAI,
  mapSpreadsheetRowsToInvoices,
} from '../src/modules/processing/aiExtractor.service.js';
import { parseDocumentFile } from '../src/modules/processing/parsers/index.js';
import type { SupportedFileType } from '../src/utils/fileSecurity.js';
import { buildMinimalPdf } from './pdfHelper.js';

interface LabeledCase {
  name: string;
  fileType: SupportedFileType;
  expectFailure?: boolean;
  createFile: (dir: string) => Promise<string>;
  expected?: {
    invoiceNumber: string;
    supplierName: string;
    subtotal: number;
    tax: number;
    total: number;
    currency: string;
  };
}

const CASES: LabeledCase[] = [
  {
    name: 'digital-invoice-1.pdf',
    fileType: 'pdf',
    createFile: async (dir) => {
      const p = path.join(dir, 'digital-invoice-1.pdf');
      await fs.writeFile(
        p,
        buildMinimalPdf([
          'Invoice Number: INV-1001',
          'Date: 2026-01-15',
          'Supplier: Acme Corp',
          'Customer: Beta LLC',
          'Subtotal: 1000.00',
          'Tax: 100.00',
          'Total: 1100.00 USD',
        ])
      );
      return p;
    },
    expected: {
      invoiceNumber: 'INV-1001',
      supplierName: 'Acme Corp',
      subtotal: 1000,
      tax: 100,
      total: 1100,
      currency: 'USD',
    },
  },
  {
    name: 'digital-invoice-2.pdf',
    fileType: 'pdf',
    createFile: async (dir) => {
      const p = path.join(dir, 'digital-invoice-2.pdf');
      await fs.writeFile(
        p,
        buildMinimalPdf([
          'Invoice Number: INV-1002',
          'Date: 2026-02-20',
          'Supplier: Nova Labs',
          'Subtotal: 500.00',
          'Tax: 25.00',
          'Total: 525.00 EUR',
        ])
      );
      return p;
    },
    expected: {
      invoiceNumber: 'INV-1002',
      supplierName: 'Nova Labs',
      subtotal: 500,
      tax: 25,
      total: 525,
      currency: 'EUR',
    },
  },
  {
    name: 'ledger.xlsx',
    fileType: 'xlsx',
    createFile: async (dir) => {
      const p = path.join(dir, 'ledger.xlsx');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([
          {
            invoiceNumber: 'INV-2001',
            invoiceDate: '2026-03-01',
            supplierName: 'Globex Inc',
            subtotal: 250,
            tax: 25,
            total: 275,
            currency: 'USD',
          },
        ]),
        'Invoices'
      );
      XLSX.writeFile(wb, p);
      return p;
    },
    expected: {
      invoiceNumber: 'INV-2001',
      supplierName: 'Globex Inc',
      subtotal: 250,
      tax: 25,
      total: 275,
      currency: 'USD',
    },
  },
  {
    name: 'export.csv',
    fileType: 'csv',
    createFile: async (dir) => {
      const p = path.join(dir, 'export.csv');
      await fs.writeFile(
        p,
        'invoiceNumber,invoiceDate,supplierName,subtotal,tax,total,currency\nINV-3001,2026-03-05,Initech,400,40,440,GBP\n'
      );
      return p;
    },
    expected: {
      invoiceNumber: 'INV-3001',
      supplierName: 'Initech',
      subtotal: 400,
      tax: 40,
      total: 440,
      currency: 'GBP',
    },
  },
  {
    name: 'scanned-receipt.png',
    fileType: 'png',
    createFile: async (dir) => {
      const p = path.join(dir, 'scanned-receipt.png');
      const svg = `<svg width="900" height="360" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" fill="white"/>
        <text x="40" y="60" font-size="28" font-family="Arial" fill="black">Invoice Number: INV-4001</text>
        <text x="40" y="110" font-size="28" font-family="Arial" fill="black">Supplier: Stark Tech</text>
        <text x="40" y="160" font-size="28" font-family="Arial" fill="black">Subtotal: 200.00</text>
        <text x="40" y="210" font-size="28" font-family="Arial" fill="black">Tax: 20.00</text>
        <text x="40" y="260" font-size="28" font-family="Arial" fill="black">Total: 220.00 USD</text>
      </svg>`;
      await sharp(Buffer.from(svg)).png().toFile(p);
      return p;
    },
    expected: {
      invoiceNumber: 'INV-4001',
      supplierName: 'Stark Tech',
      subtotal: 200,
      tax: 20,
      total: 220,
      currency: 'USD',
    },
  },
  {
    name: 'corrupted.pdf',
    fileType: 'pdf',
    expectFailure: true,
    createFile: async (dir) => {
      const p = path.join(dir, 'corrupted.pdf');
      await fs.writeFile(p, Buffer.from('%PDF-1.4\nBROKEN_BINARY_STREAM'));
      return p;
    },
  },
];

async function run(): Promise<void> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'doc-intel-eval-'));
  const rows: string[] = [];
  let succeeded = 0;
  let failed = 0;
  let expectedFailuresCaught = 0;
  let totalFields = 0;
  let matchedFields = 0;
  const durations: number[] = [];

  try {
    for (const c of CASES) {
      const filePath = await c.createFile(tmpDir);
      const start = Date.now();
      try {
        const parsed = await parseDocumentFile(filePath, c.fileType);
        const invoice =
          parsed.structuredRows && parsed.structuredRows.length > 0
            ? mapSpreadsheetRowsToInvoices(parsed.structuredRows)[0]?.invoice
            : await extractInvoiceWithAI(parsed.chunks.map((ch) => ch.text).join('\n'));

        const ms = Date.now() - start;
        durations.push(ms);
        succeeded += 1;

        let caseMatched = 0;
        let caseTotal = 0;
        if (c.expected && invoice) {
          const keys = ['invoiceNumber', 'supplierName', 'subtotal', 'tax', 'total', 'currency'] as const;
          for (const k of keys) {
            caseTotal += 1;
            totalFields += 1;
            const actual = invoice[k];
            const exp = c.expected[k];
            const isMatch =
              typeof exp === 'number'
                ? typeof actual === 'number' && Math.abs(actual - exp) <= 0.01
                : typeof actual === 'string' && actual.toLowerCase().includes(exp.toLowerCase());
            if (isMatch) {
              caseMatched += 1;
              matchedFields += 1;
            }
          }
        }

        const pct = caseTotal > 0 ? `${((caseMatched / caseTotal) * 100).toFixed(1)}%` : 'N/A';
        rows.push(`| ${c.name} | ${c.fileType.toUpperCase()} | Success | ${ms} ms | ${caseMatched}/${caseTotal} (${pct}) |`);
      } catch (err) {
        const ms = Date.now() - start;
        durations.push(ms);
        failed += 1;
        if (c.expectFailure) expectedFailuresCaught += 1;
        const msg = err instanceof Error ? err.message.slice(0, 60) : 'Error';
        rows.push(
          `| ${c.name} | ${c.fileType.toUpperCase()} | ${c.expectFailure ? 'Expected Failure (Caught)' : 'Failed'} | ${ms} ms | ${msg} |`
        );
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  const validDocs = CASES.filter((c) => !c.expectFailure).length;
  const avgMs = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
  const fieldAcc = totalFields > 0 ? ((matchedFields / totalFields) * 100).toFixed(1) : '0.0';
  const successRate = ((succeeded / CASES.length) * 100).toFixed(1);
  const validSuccessRate = ((succeeded / validDocs) * 100).toFixed(1);
  const failureRate = ((failed / CASES.length) * 100).toFixed(1);

  const report = `# Evaluation Report (Actual Measured Metrics)

Generated: ${new Date().toISOString()}
Extraction Mode: ${process.env.GEMINI_API_KEY ? `Google AI Studio (${process.env.GEMINI_MODEL || 'gemma-4-26b-a4b-it'})` : 'Deterministic Heuristic Fallback (set GEMINI_API_KEY in server/.env to evaluate live LLM)'}

## Summary Metrics
- **Total Documents Evaluated**: ${CASES.length} (${validDocs} valid + ${CASES.length - validDocs} intentionally corrupted)
- **Overall Document Success Rate**: ${succeeded}/${CASES.length} (${successRate}%)
- **Valid Document Success Rate**: ${succeeded}/${validDocs} (${validSuccessRate}%)
- **Overall Failure Rate**: ${failed}/${CASES.length} (${failureRate}%) — ${expectedFailuresCaught}/${CASES.length - validDocs} corrupted file(s) safely caught
- **Field-Level Extraction Accuracy**: ${matchedFields}/${totalFields} (${fieldAcc}%)
- **Average Processing Time**: ${avgMs} ms

## Per-Document Results
| Document | Type | Outcome | Time | Field Accuracy / Notes |
|---|---|---|---|---|
${rows.join('\n')}
`;

  const docsDir = path.resolve(process.cwd(), '../docs');
  await fs.mkdir(docsDir, { recursive: true });
  const reportPath = path.join(docsDir, 'EVALUATION_REPORT.md');
  await fs.writeFile(reportPath, report, 'utf8');
  console.log(report);
  console.log(`Saved report to ${reportPath}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

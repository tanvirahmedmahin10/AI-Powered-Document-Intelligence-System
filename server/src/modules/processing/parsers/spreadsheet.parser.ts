import fs from 'node:fs/promises';
import * as XLSX from 'xlsx';
import type { ParseResult, ParsedChunk } from './pdf.parser.js';

export async function parseSpreadsheetFile(input: string | Buffer): Promise<ParseResult> {
  const buffer = typeof input === 'string' ? await fs.readFile(input) : input;
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('Spreadsheet contains no readable sheets');
  }

  const chunks: ParsedChunk[] = [];
  const structuredRows: Array<{ sheet: string; row: number; data: Record<string, unknown> }> = [];
  let chunkIndex = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: null,
      raw: false,
    });

    if (rows.length === 0) continue;

    rows.forEach((rowObj, idx) => {
      structuredRows.push({ sheet: sheetName, row: idx + 2, data: rowObj });
    });

    const csvText = XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim();
    chunks.push({
      chunkIndex,
      pageNumber: null,
      sheetName,
      extractionMethod: 'spreadsheet',
      ocrConfidence: null,
      text: `Sheet: ${sheetName}\n${csvText}`,
    });
    chunkIndex += 1;
  }

  if (chunks.length === 0) {
    throw new Error('Spreadsheet is empty');
  }

  return {
    chunks,
    pageCount: null,
    sheetCount: workbook.SheetNames.length,
    structuredRows,
  };
}

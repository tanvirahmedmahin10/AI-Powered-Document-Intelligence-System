import fs from 'node:fs/promises';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
// Registers the Node fake worker and makes it visible to Vercel's file tracer.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';

export interface ParsedChunk {
  chunkIndex: number;
  pageNumber: number | null;
  sheetName: string | null;
  extractionMethod: 'pdf_text' | 'ocr_tesseract' | 'spreadsheet';
  ocrConfidence: number | null;
  text: string;
}

export interface ParseResult {
  chunks: ParsedChunk[];
  pageCount: number | null;
  sheetCount: number | null;
  structuredRows?: Array<{ sheet: string; row: number; data: Record<string, unknown> }>;
}

export async function parsePdfFile(input: string | Buffer): Promise<ParseResult> {
  const raw = typeof input === 'string' ? await fs.readFile(input) : input;
  const data = new Uint8Array(raw);

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
  });

  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const chunks: ParsedChunk[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    chunks.push({
      chunkIndex: pageNum - 1,
      pageNumber: pageNum,
      sheetName: null,
      extractionMethod: 'pdf_text',
      ocrConfidence: null,
      text,
    });

    page.cleanup();
  }

  await loadingTask.destroy();

  return { chunks, pageCount, sheetCount: null };
}

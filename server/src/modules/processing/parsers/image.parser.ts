import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import type { ParseResult, ParsedChunk } from './pdf.parser.js';

async function preprocessImageBuffer(input: Buffer | string, page = 0): Promise<Buffer> {
  const pipeline = sharp(input, { page });
  const meta = await pipeline.metadata();

  // Upscale small/low-res scans to improve OCR accuracy
  const targetWidth = meta.width && meta.width < 1200 ? meta.width * 2 : undefined;

  return sharp(input, { page })
    .rotate()
    .grayscale()
    .normalize()
    .sharpen()
    .resize(targetWidth ? { width: targetWidth } : undefined)
    .png()
    .toBuffer();
}

export async function parseImageFile(input: string | Buffer): Promise<ParseResult> {
  const metadata = await sharp(input).metadata();
  const totalPages = Math.max(1, metadata.pages ?? 1);
  const chunks: ParsedChunk[] = [];

  const worker = await createWorker('eng', undefined, {
    langPath: fileURLToPath(new URL('../../../..', import.meta.url)),
    gzip: false,
    cacheMethod: 'none',
  });
  try {
    for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
      const processed = await preprocessImageBuffer(input, pageIdx);
      const {
        data: { text, confidence },
      } = await worker.recognize(processed);

      chunks.push({
        chunkIndex: pageIdx,
        pageNumber: pageIdx + 1,
        sheetName: null,
        extractionMethod: 'ocr_tesseract',
        ocrConfidence: Number.isFinite(confidence) ? Math.round(confidence * 100) / 100 : null,
        text: text.trim(),
      });
    }
  } finally {
    await worker.terminate();
  }

  return { chunks, pageCount: totalPages, sheetCount: null };
}

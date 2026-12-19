import type { SupportedFileType } from '../../../utils/fileSecurity.js';
import { parseImageFile } from './image.parser.js';
import { parsePdfFile, type ParseResult } from './pdf.parser.js';
import { parseSpreadsheetFile } from './spreadsheet.parser.js';

export type { ParseResult, ParsedChunk } from './pdf.parser.js';

export async function parseDocumentFile(
  input: string | Buffer,
  fileType: SupportedFileType
): Promise<ParseResult> {
  if (fileType === 'pdf') return parsePdfFile(input);
  if (fileType === 'jpg' || fileType === 'png' || fileType === 'tiff') {
    return parseImageFile(input);
  }
  return parseSpreadsheetFile(input);
}

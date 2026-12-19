import type { SupportedFileType } from '../../../utils/fileSecurity.js';
import { parseImageFile } from './image.parser.js';
import { parsePdfFile, type ParseResult } from './pdf.parser.js';
import { parseSpreadsheetFile } from './spreadsheet.parser.js';

export type { ParseResult, ParsedChunk } from './pdf.parser.js';

export async function parseDocumentFile(
  filePath: string,
  fileType: SupportedFileType
): Promise<ParseResult> {
  if (fileType === 'pdf') return parsePdfFile(filePath);
  if (fileType === 'jpg' || fileType === 'png' || fileType === 'tiff') {
    return parseImageFile(filePath);
  }
  return parseSpreadsheetFile(filePath);
}

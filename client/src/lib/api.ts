const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:8000');

export interface DocumentItem {
  _id: string;
  originalName: string;
  fileType: string;
  sizeBytes: number;
  status: 'queued' | 'parsing' | 'ai_extracting' | 'validating' | 'indexing' | 'completed' | 'failed';
  progress: number;
  pageCount: number | null;
  sheetCount: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ValidationIssue {
  code: string;
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface LineItem {
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface ExtractedRecord {
  _id: string;
  documentId: string | { _id: string; originalName: string; fileType: string; status: string };
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplierName: string | null;
  customerName: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  currency: string | null;
  lineItems: LineItem[];
  validationIssues: ValidationIssue[];
  needsReview: boolean;
  isDuplicate: boolean;
  score?: number;
}

export interface DocumentChunk {
  _id: string;
  chunkIndex: number;
  pageNumber: number | null;
  sheetName: string | null;
  extractionMethod: string;
  ocrConfidence: number | null;
  text: string;
}

export interface ProcessingHistoryItem {
  _id: string;
  stage: string;
  status: string;
  durationMs: number | null;
  message: string;
  createdAt: string;
}

export interface CrossVerificationItem {
  _id: string;
  comparisonType: 'pdf_pdf' | 'pdf_excel' | 'other';
  sourceDocumentId: { _id: string; originalName: string; fileType: string };
  targetDocumentId: { _id: string; originalName: string; fileType: string };
  invoiceNumber: string | null;
  supplierName: string | null;
  status: 'matched' | 'mismatch';
  discrepancies: Array<{
    field: string;
    sourceValue: string | number | null;
    targetValue: string | number | null;
    message: string;
  }>;
}

async function handleJson<T>(res: Response): Promise<T> {
  if (res.status === 401 && typeof window !== 'undefined') {
    window.location.href = '/login';
    throw new Error('Authentication required');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data?.error?.message;
    if (typeof message === 'string') throw new Error(message);
    if (res.status === 413) throw new Error('Upload too large. Send fewer or smaller files.');
    if (res.status === 429) throw new Error('Too many requests. Please wait and try again.');
    if (res.status >= 500) throw new Error(`The API is unavailable (HTTP ${res.status}).`);
    throw new Error(`Request failed (HTTP ${res.status}).`);
  }
  if (data === null) throw new Error('The API returned an unexpected response.');
  return data as T;
}

export async function uploadDocuments(files: File[]) {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file);
  }
  const res = await fetch(`${API_BASE}/api/documents/upload`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  return handleJson<{
    uploaded: Array<{ documentId: string; originalName: string; status: string }>;
    rejected: Array<{ originalName: string; reason: string }>;
  }>(res);
}

export async function fetchDocuments() {
  const res = await fetch(`${API_BASE}/api/documents?limit=50`, {
    cache: 'no-store',
    credentials: 'include',
  });
  return handleJson<{ documents: DocumentItem[] }>(res);
}

export async function fetchDocumentDetail(id: string) {
  const res = await fetch(`${API_BASE}/api/documents/${id}`, {
    cache: 'no-store',
    credentials: 'include',
  });
  return handleJson<{
    document: DocumentItem;
    chunks: DocumentChunk[];
    records: ExtractedRecord[];
    history: ProcessingHistoryItem[];
    crossVerifications: CrossVerificationItem[];
  }>(res);
}

export async function reprocessDocument(id: string) {
  const res = await fetch(`${API_BASE}/api/documents/${id}/reprocess`, {
    method: 'POST',
    credentials: 'include',
  });
  return handleJson<{ success: boolean }>(res);
}

export async function deleteDocument(id: string) {
  const res = await fetch(`${API_BASE}/api/documents/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return handleJson<{ success: boolean; deletedId: string }>(res);
}

export async function deleteAllDocuments() {
  const res = await fetch(`${API_BASE}/api/documents`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return handleJson<{ success: boolean; deletedCount: number }>(res);
}

export async function updateRecord(id: string, patch: Partial<ExtractedRecord>) {
  const res = await fetch(`${API_BASE}/api/records/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleJson<{ record: ExtractedRecord }>(res);
}

export async function searchRecords(params: {
  q?: string;
  mode?: 'keyword' | 'semantic';
  supplier?: string;
  needsReview?: string;
  minTotal?: string;
  maxTotal?: string;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const res = await fetch(`${API_BASE}/api/search?${qs.toString()}`, {
    cache: 'no-store',
    credentials: 'include',
  });
  return handleJson<{ mode: string; results: ExtractedRecord[] }>(res);
}

export async function fetchCrossVerifications() {
  const res = await fetch(`${API_BASE}/api/cross-verify`, {
    cache: 'no-store',
    credentials: 'include',
  });
  return handleJson<{ results: CrossVerificationItem[] }>(res);
}

export async function runCrossVerification() {
  const res = await fetch(`${API_BASE}/api/cross-verify/run`, {
    method: 'POST',
    credentials: 'include',
  });
  return handleJson<{ count: number; mismatches: number }>(res);
}

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  deleteAllDocuments,
  deleteDocument,
  fetchDocuments,
  reprocessDocument,
  uploadDocuments,
  type DocumentItem,
} from '@/lib/api';

function statusVariant(status: DocumentItem['status']) {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'destructive';
  if (status === 'queued') return 'secondary';
  return 'warning';
}

export default function DashboardPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const hasPendingDocuments = documents.some(
    (document) => document.status !== 'completed' && document.status !== 'failed'
  );

  const loadDocs = useCallback(async () => {
    try {
      const data = await fetchDocuments();
      setDocuments(data.documents);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load documents.');
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  useEffect(() => {
    const timer = setInterval(() => void loadDocs(), hasPendingDocuments ? 5000 : 30000);
    return () => clearInterval(timer);
  }, [hasPendingDocuments, loadDocs]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await uploadDocuments(selectedFiles);
      const rejectedMsg =
        res.rejected.length > 0
          ? ` (${res.rejected.length} rejected: ${res.rejected.map((r) => r.originalName).join(', ')})`
          : '';
      setMessage(`Uploaded ${res.uploaded.length} document(s).${rejectedMsg}`);
      setSelectedFiles([]);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleReprocess = async (id: string) => {
    try {
      await reprocessDocument(id);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reprocess failed');
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Delete "${name}" and all its extracted data?`)) return;
    try {
      await deleteDocument(id);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Delete ALL documents, extracted records, and cross-verifications?')) return;
    try {
      await deleteAllDocuments();
      setMessage('All documents cleared.');
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clear all failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Document Dashboard</h1>
        <p className="text-sm text-slate-500">
          Upload PDFs, scanned images (JPG, PNG, TIFF), Excel spreadsheets, or CSV files for AI extraction and validation.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upload Documents</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpload} className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-6 transition hover:border-slate-400">
              <Upload className="mb-2 h-7 w-7 text-slate-500" />
              <span className="text-sm font-medium text-slate-700">
                Click to choose multiple files (PDF, JPG, PNG, TIFF, XLSX, XLS, CSV)
              </span>
              <input
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => setSelectedFiles(Array.from(e.target.files ?? []))}
              />
            </label>

            {selectedFiles.length > 0 && (
              <div className="rounded-md bg-slate-100 p-3 text-xs text-slate-700">
                <strong>{selectedFiles.length} file(s) selected:</strong>{' '}
                {selectedFiles.map((f) => f.name).join(', ')}
              </div>
            )}

            {message && <p className="text-sm text-emerald-700">{message}</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}

            <Button type="submit" disabled={uploading || selectedFiles.length === 0}>
              {uploading ? 'Uploading...' : 'Upload & Process'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Processing Queue ({documents.length})</CardTitle>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadDocs()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {documents.length > 0 && (
              <Button variant="destructive" size="sm" onClick={() => void handleClearAll()}>
                <Trash2 className="h-3.5 w-3.5" />
                Clear All
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {loadError && <p role="alert" className="mb-3 text-sm text-red-600">{loadError}</p>}
          {documents.length === 0 && loadError ? null : documents.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No documents uploaded yet. Upload invoices above to get started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">File</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Progress</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documents.map((doc) => (
                    <tr key={doc._id}>
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {doc.originalName}
                        {doc.errorMessage && (
                          <p className="text-xs font-normal text-red-600">{doc.errorMessage}</p>
                        )}
                      </td>
                      <td className="py-3 pr-4 uppercase text-slate-500">{doc.fileType}</td>
                      <td className="py-3 pr-4">
                        <Badge variant={statusVariant(doc.status)}>{doc.status}</Badge>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-slate-900 transition-all"
                              style={{ width: `${doc.progress}%` }}
                            />
                          </div>
                          <span className="text-xs text-slate-500">{doc.progress}%</span>
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Link href={`/documents/${doc._id}`}>
                            <Button variant="outline" size="sm">
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </Button>
                          </Link>
                          {doc.status === 'failed' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleReprocess(doc._id)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Retry
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            onClick={() => void handleDelete(doc._id, doc.originalName)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  fetchDocumentDetail,
  updateRecord,
  type CrossVerificationItem,
  type DocumentChunk,
  type DocumentItem,
  type ExtractedRecord,
  type ProcessingHistoryItem,
} from '@/lib/api';

function RecordEditor({
  record,
  onSaved,
}: {
  record: ExtractedRecord;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    invoiceNumber: record.invoiceNumber ?? '',
    invoiceDate: record.invoiceDate ?? '',
    supplierName: record.supplierName ?? '',
    customerName: record.customerName ?? '',
    subtotal: record.subtotal?.toString() ?? '',
    tax: record.tax?.toString() ?? '',
    total: record.total?.toString() ?? '',
    currency: record.currency ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const parseNum = (v: string) => {
    if (!v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await updateRecord(record._id, {
        invoiceNumber: form.invoiceNumber || null,
        invoiceDate: form.invoiceDate || null,
        supplierName: form.supplierName || null,
        customerName: form.customerName || null,
        subtotal: parseNum(form.subtotal),
        tax: parseNum(form.tax),
        total: parseNum(form.total),
        currency: form.currency || null,
      });
      setMsg('Saved and re-validated!');
      onSaved();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Invoice Record {record.invoiceNumber || '(Unnumbered)'}</CardTitle>
        {record.needsReview ? (
          <Badge variant="warning">
            <AlertTriangle className="mr-1 h-3 w-3" />
            Needs Review
          </Badge>
        ) : (
          <Badge variant="success">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            Validated
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {record.validationIssues.length > 0 && (
          <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-semibold text-amber-900">Validation Issues:</p>
            {record.validationIssues.map((issue, idx) => (
              <p key={idx} className="text-xs text-amber-800">
                • <strong>[{issue.severity.toUpperCase()}]</strong> {issue.message}
              </p>
            ))}
          </div>
        )}

        <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-slate-600">Invoice Number</label>
            <Input
              value={form.invoiceNumber}
              onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Invoice Date</label>
            <Input
              value={form.invoiceDate}
              onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Supplier Name</label>
            <Input
              value={form.supplierName}
              onChange={(e) => setForm({ ...form, supplierName: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Customer Name</label>
            <Input
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Subtotal</label>
            <Input
              type="number"
              step="0.01"
              value={form.subtotal}
              onChange={(e) => setForm({ ...form, subtotal: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Tax</label>
            <Input
              type="number"
              step="0.01"
              value={form.tax}
              onChange={(e) => setForm({ ...form, tax: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Total</label>
            <Input
              type="number"
              step="0.01"
              value={form.total}
              onChange={(e) => setForm({ ...form, total: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Currency</label>
            <Input
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
            />
          </div>

          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Corrections & Re-validate'}
            </Button>
            {msg && <span className="text-xs text-emerald-700">{msg}</span>}
          </div>
        </form>

        {record.lineItems.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-700">Line Items</p>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-1">Description</th>
                  <th className="py-1">Qty</th>
                  <th className="py-1">Unit Price</th>
                  <th className="py-1">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {record.lineItems.map((li, i) => (
                  <tr key={i}>
                    <td className="py-1">{li.description ?? '—'}</td>
                    <td className="py-1">{li.quantity ?? '—'}</td>
                    <td className="py-1">{li.unitPrice ?? '—'}</td>
                    <td className="py-1">{li.amount ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [records, setRecords] = useState<ExtractedRecord[]>([]);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [history, setHistory] = useState<ProcessingHistoryItem[]>([]);
  const [crossVerifications, setCrossVerifications] = useState<CrossVerificationItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchDocumentDetail(params.id);
      setDoc(data.document);
      setRecords(data.records);
      setChunks(data.chunks);
      setHistory(data.history);
      setCrossVerifications(data.crossVerifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document');
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!doc) return <p className="text-sm text-slate-500">Loading document...</p>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <Link href="/" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
          </Link>
          <h1 className="text-xl font-bold text-slate-900">{doc.originalName}</h1>
          <p className="text-xs text-slate-500">
            Type: {doc.fileType.toUpperCase()} · Status: {doc.status} · Progress: {doc.progress}%
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {records.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-sm text-slate-500">
              No extracted invoice records yet.
            </CardContent>
          </Card>
        ) : (
          records.map((rec) => <RecordEditor key={rec._id} record={rec} onSaved={() => void load()} />)
        )}
      </div>

      {crossVerifications.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Cross-Verification Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {crossVerifications.map((cv) => (
              <div key={cv._id} className="rounded border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    Invoice {cv.invoiceNumber} ({cv.comparisonType.toUpperCase()})
                  </span>
                  <Badge variant={cv.status === 'matched' ? 'success' : 'destructive'}>
                    {cv.status}
                  </Badge>
                </div>
                {cv.discrepancies.map((d, i) => (
                  <p key={i} className="mt-1 text-red-700">
                    • {d.message}
                  </p>
                ))}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Extracted Text Chunks ({chunks.length})</CardTitle>
          </CardHeader>
          <CardContent className="max-h-80 space-y-3 overflow-y-auto">
            {chunks.map((c) => (
              <div key={c._id} className="rounded bg-slate-50 p-3 text-xs">
                <p className="mb-1 font-semibold text-slate-600">
                  {c.sheetName ? `Sheet: ${c.sheetName}` : `Page ${c.pageNumber ?? c.chunkIndex + 1}`} (
                  {c.extractionMethod})
                </p>
                <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-800">
                  {c.text || '(empty)'}
                </pre>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Processing History</CardTitle>
          </CardHeader>
          <CardContent className="max-h-80 space-y-2 overflow-y-auto text-xs">
            {history.map((h) => (
              <div key={h._id} className="flex items-start justify-between border-b border-slate-100 pb-2">
                <div>
                  <span className="font-semibold uppercase text-slate-700">{h.stage}</span>{' '}
                  <span className="text-slate-500">({h.status})</span>
                  <p className="text-slate-600">{h.message}</p>
                </div>
                {h.durationMs !== null && <span className="text-slate-400">{h.durationMs}ms</span>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

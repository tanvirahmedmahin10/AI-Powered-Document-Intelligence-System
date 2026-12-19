'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, Save, XCircle } from 'lucide-react';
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
  onSaved: () => Promise<void> | void;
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
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setForm({
      invoiceNumber: record.invoiceNumber ?? '',
      invoiceDate: record.invoiceDate ?? '',
      supplierName: record.supplierName ?? '',
      customerName: record.customerName ?? '',
      subtotal: record.subtotal?.toString() ?? '',
      tax: record.tax?.toString() ?? '',
      total: record.total?.toString() ?? '',
      currency: record.currency ?? '',
    });
  }, [
    record._id,
    record.invoiceNumber,
    record.invoiceDate,
    record.supplierName,
    record.customerName,
    record.subtotal,
    record.tax,
    record.total,
    record.currency,
  ]);

  const errors = record.validationIssues.filter((i) => i.severity === 'error');
  const warnings = record.validationIssues.filter((i) => i.severity === 'warning');

  const getFieldIssues = (field: string) =>
    record.validationIssues.filter((i) => i.field === field);

  const getFieldBorderClass = (field: string) => {
    const fieldIssues = getFieldIssues(field);
    if (fieldIssues.some((i) => i.severity === 'error')) {
      return 'border-red-500 bg-red-50/40 focus:ring-red-500/20';
    }
    if (fieldIssues.some((i) => i.severity === 'warning')) {
      return 'border-amber-500 bg-amber-50/40 focus:ring-amber-500/20';
    }
    return '';
  };

  const renderFieldHint = (field: string) => {
    const fieldIssues = getFieldIssues(field);
    if (fieldIssues.length === 0) return null;
    const top = fieldIssues.find((i) => i.severity === 'error') ?? fieldIssues[0];
    return (
      <p
        className={`mt-1 text-[11px] ${
          top.severity === 'error' ? 'text-red-600' : 'text-amber-700'
        }`}
      >
        {top.message}
      </p>
    );
  };

  const parseMonetaryInput = (label: string, raw: string): { value: number | null; error?: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null };
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      return { value: null, error: `${label} must be a valid number.` };
    }
    return { value: n };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedSubtotal = parseMonetaryInput('Subtotal', form.subtotal);
    const parsedTax = parseMonetaryInput('Tax', form.tax);
    const parsedTotal = parseMonetaryInput('Total', form.total);

    const numericInputError = parsedSubtotal.error || parsedTax.error || parsedTotal.error;
    if (numericInputError) {
      setFeedback({ type: 'error', text: numericInputError });
      return;
    }

    setSaving(true);
    try {
      const res = await updateRecord(record._id, {
        invoiceNumber: form.invoiceNumber.trim() || null,
        invoiceDate: form.invoiceDate.trim() || null,
        supplierName: form.supplierName.trim() || null,
        customerName: form.customerName.trim() || null,
        subtotal: parsedSubtotal.value,
        tax: parsedTax.value,
        total: parsedTotal.value,
        currency: form.currency.trim() ? form.currency.trim().toUpperCase() : null,
      });

      await onSaved();

      const updated = res.record;
      const errCount = updated.validationIssues.filter((i) => i.severity === 'error').length;
      const warnCount = updated.validationIssues.filter((i) => i.severity === 'warning').length;

      if (!updated.needsReview && errCount === 0 && warnCount === 0) {
        setFeedback({
          type: 'success',
          text: 'Saved and re-validated! All validation checks passed — status is now Validated.',
        });
      } else {
        setFeedback({
          type: errCount > 0 ? 'error' : 'warning',
          text: `Saved and re-validated — ${errCount} error(s) and ${warnCount} warning(s) remaining.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save failed',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Invoice Record {record.invoiceNumber || '(Unnumbered)'}</CardTitle>
        <div className="flex items-center gap-2">
          {errors.length > 0 && (
            <Badge variant="destructive">
              <XCircle className="mr-1 h-3 w-3" />
              {errors.length} Error{errors.length > 1 ? 's' : ''}
            </Badge>
          )}
          {warnings.length > 0 && (
            <Badge variant="warning">
              <AlertTriangle className="mr-1 h-3 w-3" />
              {warnings.length} Warning{warnings.length > 1 ? 's' : ''}
            </Badge>
          )}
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
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {errors.length > 0 && (
          <div className="space-y-1 rounded-md border border-red-200 bg-red-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-red-900">
              <XCircle className="h-3.5 w-3.5 text-red-600" />
              Validation Errors ({errors.length})
            </p>
            {errors.map((issue, idx) => (
              <p key={`${issue.code}-${issue.field}-${idx}`} className="text-xs text-red-800">
                • <strong>[ERROR]</strong> {issue.message}
              </p>
            ))}
          </div>
        )}

        {warnings.length > 0 && (
          <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Validation Warnings ({warnings.length})
            </p>
            {warnings.map((issue, idx) => (
              <p key={`${issue.code}-${issue.field}-${idx}`} className="text-xs text-amber-800">
                • <strong>[WARNING]</strong> {issue.message}
              </p>
            ))}
          </div>
        )}

        <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-slate-600">Invoice Number *</label>
            <Input
              className={getFieldBorderClass('invoiceNumber')}
              value={form.invoiceNumber}
              onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
            />
            {renderFieldHint('invoiceNumber')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Invoice Date * (YYYY-MM-DD)</label>
            <Input
              className={getFieldBorderClass('invoiceDate')}
              placeholder="2026-04-10"
              value={form.invoiceDate}
              onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
            />
            {renderFieldHint('invoiceDate')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Supplier Name *</label>
            <Input
              className={getFieldBorderClass('supplierName')}
              value={form.supplierName}
              onChange={(e) => setForm({ ...form, supplierName: e.target.value })}
            />
            {renderFieldHint('supplierName')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Customer Name</label>
            <Input
              className={getFieldBorderClass('customerName')}
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
            {renderFieldHint('customerName')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Subtotal</label>
            <Input
              type="number"
              step="0.01"
              className={getFieldBorderClass('subtotal')}
              value={form.subtotal}
              onChange={(e) => setForm({ ...form, subtotal: e.target.value })}
            />
            {renderFieldHint('subtotal')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Tax</label>
            <Input
              type="number"
              step="0.01"
              className={getFieldBorderClass('tax')}
              value={form.tax}
              onChange={(e) => setForm({ ...form, tax: e.target.value })}
            />
            {renderFieldHint('tax')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Total *</label>
            <Input
              type="number"
              step="0.01"
              className={getFieldBorderClass('total')}
              value={form.total}
              onChange={(e) => setForm({ ...form, total: e.target.value })}
            />
            {renderFieldHint('total')}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Currency * (ISO 3-letter)</label>
            <Input
              className={getFieldBorderClass('currency')}
              placeholder="USD"
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
            />
            {renderFieldHint('currency')}
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {saving ? 'Saving & Re-validating...' : 'Save Corrections & Re-validate'}
            </Button>
            {feedback && (
              <span
                className={`text-xs font-medium ${
                  feedback.type === 'success'
                    ? 'text-emerald-700'
                    : feedback.type === 'warning'
                      ? 'text-amber-700'
                      : 'text-red-600'
                }`}
              >
                {feedback.text}
              </span>
            )}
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

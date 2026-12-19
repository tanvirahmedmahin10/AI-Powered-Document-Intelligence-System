'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { searchRecords, type ExtractedRecord } from '@/lib/api';

export default function SearchPage() {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'keyword' | 'semantic'>('keyword');
  const [needsReview, setNeedsReview] = useState('');
  const [results, setResults] = useState<ExtractedRecord[]>([]);
  const [activeMode, setActiveMode] = useState('');
  const [loading, setLoading] = useState(false);

  const runSearch = async () => {
    setLoading(true);
    try {
      const data = await searchRecords({ q, mode, needsReview });
      setResults(data.results);
      setActiveMode(data.mode);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Search Documents</h1>
        <p className="text-sm text-slate-500">
          Filter processed invoices by keyword or run semantic similarity search.
        </p>
      </div>

      <Card>
        <CardContent className="pt-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="flex flex-wrap items-center gap-3"
          >
            <Input
              className="min-w-[220px] flex-1"
              placeholder="Search invoice #, supplier, customer, or description..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'keyword' | 'semantic')}
            >
              <option value="keyword">Keyword Search</option>
              <option value="semantic">Semantic Search</option>
            </select>
            <select
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm"
              value={needsReview}
              onChange={(e) => setNeedsReview(e.target.value)}
            >
              <option value="">All Records</option>
              <option value="true">Needs Review Only</option>
              <option value="false">Validated Only</option>
            </select>
            <Button type="submit" disabled={loading}>
              <Search className="h-4 w-4" />
              {loading ? 'Searching...' : 'Search'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Results ({results.length}) {activeMode && <span className="text-xs font-normal text-slate-400">· {activeMode}</span>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {results.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No matching records found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {results.map((rec) => {
                const docId = typeof rec.documentId === 'string' ? rec.documentId : rec.documentId?._id;
                const docName =
                  typeof rec.documentId === 'string' ? rec.documentId : rec.documentId?.originalName;
                return (
                  <div key={rec._id} className="flex items-center justify-between py-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {rec.invoiceNumber || 'No Invoice #'} — {rec.supplierName || 'Unknown Supplier'}
                      </p>
                      <p className="text-xs text-slate-500">
                        File: {docName} · Date: {rec.invoiceDate || '—'} · Total:{' '}
                        {rec.total !== null ? `${rec.total} ${rec.currency ?? ''}` : '—'}
                        {rec.score !== undefined ? ` · Score: ${rec.score}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={rec.needsReview ? 'warning' : 'success'}>
                        {rec.needsReview ? 'Needs Review' : 'Validated'}
                      </Badge>
                      {docId && (
                        <Link href={`/documents/${docId}`}>
                          <Button variant="outline" size="sm">
                            Open
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  fetchCrossVerifications,
  runCrossVerification,
  type CrossVerificationItem,
} from '@/lib/api';

export default function CrossVerifyPage() {
  const [items, setItems] = useState<CrossVerificationItem[]>([]);
  const [running, setRunning] = useState(false);

  const load = async () => {
    const data = await fetchCrossVerifications();
    setItems(data.results);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleRun = async () => {
    setRunning(true);
    try {
      await runCrossVerification();
      await load();
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Cross-Verification</h1>
          <p className="text-sm text-slate-500">
            PDF–PDF and PDF–Excel/CSV invoice comparison and discrepancy tracking.
          </p>
        </div>
        <Button onClick={handleRun} disabled={running}>
          <GitCompare className="h-4 w-4" />
          {running ? 'Running...' : 'Run Cross-Verification'}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Matched Pairs ({items.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No cross-document invoice matches found yet. Upload a PDF and an Excel/CSV containing the same invoice number to see comparisons.
            </p>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div key={item._id} className="rounded-lg border border-slate-200 p-4 text-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-900">
                        Invoice {item.invoiceNumber || '—'}
                      </span>{' '}
                      <Badge variant="secondary">{item.comparisonType.toUpperCase()}</Badge>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.sourceDocumentId?.originalName} ↔ {item.targetDocumentId?.originalName}
                      </p>
                    </div>
                    <Badge variant={item.status === 'matched' ? 'success' : 'destructive'}>
                      {item.status}
                    </Badge>
                  </div>
                  {item.discrepancies.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-red-700">
                      {item.discrepancies.map((d, idx) => (
                        <li key={idx}>• {d.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

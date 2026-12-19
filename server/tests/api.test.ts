import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { CrossVerificationModel } from '../src/modules/crossVerify/crossVerify.model.js';
import {
  DocumentChunkModel,
  DocumentModel,
  ProcessingHistoryModel,
} from '../src/modules/documents/document.model.js';
import { processDocumentById } from '../src/modules/processing/queue.service.js';
import { ExtractedRecordModel } from '../src/modules/records/record.model.js';
import { buildMinimalPdf } from '../eval/pdfHelper.js';

describe('End-to-End Backend API', () => {
  let mongo: MongoMemoryServer;
  let uploadDir: string;
  let app: ReturnType<typeof createApp>;

  const VALID_TOKEN = 'test-session-token-123';
  const AUTH_COOKIE = `better-auth.session_token=${VALID_TOKEN}.signedpart`;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await mongoose.connection.db!.collection('session').insertOne({
      token: VALID_TOKEN,
      userId: 'user-1',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'doc-intel-api-'));
    app = createApp({
      uploadDir,
      autoEnqueue: false, // We trigger processDocumentById deterministically in tests
      disableRateLimit: true,
    });
  });

  afterEach(async () => {
    await Promise.all([
      DocumentModel.deleteMany({}),
      DocumentChunkModel.deleteMany({}),
      ExtractedRecordModel.deleteMany({}),
      ProcessingHistoryModel.deleteMany({}),
      CrossVerificationModel.deleteMany({}),
    ]);
    const files = await fs.readdir(uploadDir);
    await Promise.all(files.map((f) => fs.unlink(path.join(uploadDir, f))));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
    await fs.rm(uploadDir, { recursive: true, force: true });
  });

  it('returns healthy status from /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
  });

  it('blocks unauthenticated and invalid-session requests with 401', async () => {
    const noAuth = await request(app).get('/api/documents');
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error.code).toBe('UNAUTHORIZED');

    const badCookie = await request(app)
      .get('/api/search?q=test')
      .set('Cookie', 'better-auth.session_token=invalid-token.sig');
    expect(badCookie.status).toBe(401);
  });

  it('rejects spoofed magic bytes and cleans up disk', async () => {
    const res = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', AUTH_COOKIE)
      .attach('files', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(400);
    expect(await fs.readdir(uploadDir)).toHaveLength(0);
  });

  it('uploads PDF + CSV, processes, detects PDF-Excel mismatch, searches, and applies manual correction', async () => {
    const pdfBuf = buildMinimalPdf([
      'Invoice Number: INV-5001',
      'Date: 2026-04-01',
      'Supplier: Orion Supply',
      'Subtotal: 100.00',
      'Tax: 10.00',
      'Total: 120.00 USD', // intentional math error: 100 + 10 != 120
    ]);

    const csvBuf = Buffer.from(
      'invoiceNumber,invoiceDate,supplierName,subtotal,tax,total,currency\nINV-5001,2026-04-01,Orion Supply,100,10,110,USD\n'
    );

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', AUTH_COOKIE)
      .attach('files', pdfBuf, { filename: 'orion.pdf', contentType: 'application/pdf' })
      .attach('files', csvBuf, { filename: 'orion.csv', contentType: 'text/csv' });

    expect(uploadRes.status).toBe(202);
    expect(uploadRes.body.uploaded).toHaveLength(2);

    const pdfDocId = uploadRes.body.uploaded[0].documentId as string;
    const csvDocId = uploadRes.body.uploaded[1].documentId as string;

    await processDocumentById(pdfDocId);
    await processDocumentById(csvDocId);

    // Inspect PDF document results
    const pdfDetail = await request(app).get(`/api/documents/${pdfDocId}`).set('Cookie', AUTH_COOKIE);
    expect(pdfDetail.status).toBe(200);
    expect(pdfDetail.body.document.status).toBe('completed');
    expect(pdfDetail.body.records).toHaveLength(1);
    expect(pdfDetail.body.records[0].needsReview).toBe(true);

    // Cross-verification should detect PDF vs CSV total mismatch (120 vs 110)
    const crossRes = await request(app).get('/api/cross-verify').set('Cookie', AUTH_COOKIE);
    expect(crossRes.status).toBe(200);
    expect(crossRes.body.results).toHaveLength(1);
    expect(crossRes.body.results[0].comparisonType).toBe('pdf_excel');
    expect(crossRes.body.results[0].status).toBe('mismatch');

    // Keyword & semantic search
    const kwSearch = await request(app).get('/api/search?q=Orion&mode=keyword').set('Cookie', AUTH_COOKIE);
    expect(kwSearch.status).toBe(200);
    expect(kwSearch.body.results.length).toBeGreaterThanOrEqual(1);

    const semSearch = await request(app)
      .get('/api/search?q=Orion%20Supply&mode=semantic')
      .set('Cookie', AUTH_COOKIE);
    expect(semSearch.status).toBe(200);
    expect(semSearch.body.results.length).toBeGreaterThanOrEqual(1);

    // Manual correction on PDF record fixes total from 120 -> 110
    const pdfRecordId = pdfDetail.body.records[0]._id as string;
    const patchRes = await request(app)
      .patch(`/api/records/${pdfRecordId}`)
      .set('Cookie', AUTH_COOKIE)
      .send({ total: 110 });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.record.total).toBe(110);
    expect(patchRes.body.record.manualCorrections).toHaveLength(1);

    // Cross-verification should now be matched!
    const crossAfter = await request(app).get('/api/cross-verify').set('Cookie', AUTH_COOKIE);
    expect(crossAfter.body.results[0].status).toBe('matched');
  });

  it('marks corrupted files as failed and supports reprocess endpoint', async () => {
    const corruptPdf = Buffer.from('%PDF-1.4\nthis-is-corrupted');
    const up = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', AUTH_COOKIE)
      .attach('files', corruptPdf, { filename: 'broken.pdf', contentType: 'application/pdf' });

    const docId = up.body.uploaded[0].documentId as string;
    await processDocumentById(docId);

    const detail = await request(app).get(`/api/documents/${docId}`).set('Cookie', AUTH_COOKIE);
    expect(detail.body.document.status).toBe('failed');
    expect(detail.body.document.errorMessage).toBeTruthy();

    const reprocess = await request(app)
      .post(`/api/documents/${docId}/reprocess`)
      .set('Cookie', AUTH_COOKIE);
    expect(reprocess.status).toBe(202);
  });

  it('processes and reprocesses a Vercel upload after its temporary file is removed', async () => {
    const csv = Buffer.from('invoiceNumber,supplierName,total,currency\nINV-9001,Orion Supply,100,USD\n');
    vi.stubEnv('VERCEL', '1');
    try {
      const vercelApp = createApp({ uploadDir, disableRateLimit: true });
      const upload = await request(vercelApp)
        .post('/api/documents/upload')
        .set('Cookie', AUTH_COOKIE)
        .attach('files', csv, { filename: 'invoice.csv', contentType: 'text/csv' });
      expect(upload.status).toBe(202);
      expect(await fs.readdir(uploadDir)).toEqual([]);
      const id = upload.body.uploaded[0].documentId;

      const reprocess = await request(vercelApp)
        .post(`/api/documents/${id}/reprocess`)
        .set('Cookie', AUTH_COOKIE);
      expect(reprocess.status).toBe(202);

      const detail = await request(vercelApp).get(`/api/documents/${id}`).set('Cookie', AUTH_COOKIE);
      expect(detail.body.document.status).toBe('completed');
      expect(detail.body.document).not.toHaveProperty('sourceFile');
      expect(detail.body.records).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('enforces supplier-scoped duplicate detection and clears resolved issues on re-validation', async () => {
    const doc = await DocumentModel.create({
      originalName: 'test.pdf',
      storedFilename: 'test-dup.pdf',
      storagePath: path.join(uploadDir, 'test-dup.pdf'),
      mimeType: 'application/pdf',
      fileType: 'pdf',
      sizeBytes: 100,
      sha256: 'd'.repeat(64),
      status: 'completed',
    });

    const recA = await ExtractedRecordModel.create({
      documentId: doc._id,
      invoiceNumber: 'INV-DUP-1',
      invoiceDate: '2026-01-10',
      supplierName: 'Alpha Supply',
      customerName: 'Beta LLC',
      subtotal: 100,
      tax: 10,
      total: 110,
      currency: 'USD',
    });

    // Different supplier sharing same invoiceNumber must NOT be flagged as duplicate
    const recDifferentSupplier = await ExtractedRecordModel.create({
      documentId: doc._id,
      invoiceNumber: 'INV-DUP-1',
      invoiceDate: '2026-01-10',
      supplierName: 'Gamma Logistics',
      customerName: 'Beta LLC',
      subtotal: 100,
      tax: 10,
      total: 110,
      currency: 'USD',
    });

    const diffRes = await request(app)
      .patch(`/api/records/${recDifferentSupplier._id}`)
      .set('Cookie', AUTH_COOKIE)
      .send({});
    expect(diffRes.status).toBe(200);
    expect(diffRes.body.record.isDuplicate).toBe(false);
    expect(diffRes.body.record.needsReview).toBe(false);

    // Same supplier (different casing/spaces) + same invoiceNumber MUST be flagged as duplicate
    const recSameSupplier = await ExtractedRecordModel.create({
      documentId: doc._id,
      invoiceNumber: 'inv-dup-1',
      invoiceDate: '2026-01-10',
      supplierName: '  alpha   supply ',
      customerName: 'Beta LLC',
      subtotal: 100,
      tax: 10,
      total: 110,
      currency: 'USD',
    });

    const dupRes = await request(app)
      .patch(`/api/records/${recSameSupplier._id}`)
      .set('Cookie', AUTH_COOKIE)
      .send({});
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.record.isDuplicate).toBe(true);
    expect(dupRes.body.record.needsReview).toBe(true);
    expect(dupRes.body.record.validationIssues.map((i: { code: string }) => i.code)).toContain(
      'DUPLICATE_INVOICE'
    );

    // Changing invoiceNumber resolves the duplicate warning and transitions to Validated
    const fixedRes = await request(app)
      .patch(`/api/records/${recSameSupplier._id}`)
      .set('Cookie', AUTH_COOKIE)
      .send({ invoiceNumber: 'INV-DUP-2' });
    expect(fixedRes.status).toBe(200);
    expect(fixedRes.body.record.isDuplicate).toBe(false);
    expect(fixedRes.body.record.needsReview).toBe(false);
    expect(fixedRes.body.record.validationIssues).toHaveLength(0);

    // Re-validating recA must NOT flag itself as a duplicate
    const selfRes = await request(app)
      .patch(`/api/records/${recA._id}`)
      .set('Cookie', AUTH_COOKIE)
      .send({});
    expect(selfRes.status).toBe(200);
    expect(selfRes.body.record.isDuplicate).toBe(false);
    expect(selfRes.body.record.needsReview).toBe(false);
  });
});

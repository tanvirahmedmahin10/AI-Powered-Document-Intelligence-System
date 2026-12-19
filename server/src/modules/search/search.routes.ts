import { Router } from 'express';
import { generateEmbedding } from '../processing/aiExtractor.service.js';
import { ExtractedRecordModel } from '../records/record.model.js';

export const searchRouter = Router();

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function tokenSimilarity(query: string, text: string): number {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1)
    );
  const qTokens = tokenize(query);
  const tTokens = tokenize(text);
  if (qTokens.size === 0 || tTokens.size === 0) return 0;

  let matches = 0;
  for (const qt of qTokens) {
    for (const tt of tTokens) {
      if (tt.includes(qt) || qt.includes(tt)) {
        matches += 1;
        break;
      }
    }
  }
  return matches / Math.sqrt(qTokens.size * tTokens.size);
}

// GET /api/search?q=...&mode=keyword|semantic&supplier=...&needsReview=true&minTotal=...&maxTotal=...
searchRouter.get('/', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const mode = req.query.mode === 'semantic' ? 'semantic' : 'keyword';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

    const filter: Record<string, unknown> = {};
    if (typeof req.query.supplier === 'string' && req.query.supplier.trim()) {
      filter.supplierName = new RegExp(req.query.supplier.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    if (typeof req.query.invoiceNumber === 'string' && req.query.invoiceNumber.trim()) {
      filter.invoiceNumber = new RegExp(
        req.query.invoiceNumber.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }
    if (req.query.needsReview === 'true') filter.needsReview = true;
    if (req.query.needsReview === 'false') filter.needsReview = false;

    const minTotal = req.query.minTotal !== undefined && req.query.minTotal !== '' ? Number(req.query.minTotal) : null;
    const maxTotal = req.query.maxTotal !== undefined && req.query.maxTotal !== '' ? Number(req.query.maxTotal) : null;
    if ((minTotal !== null && Number.isFinite(minTotal)) || (maxTotal !== null && Number.isFinite(maxTotal))) {
      const totalRange: Record<string, number> = {};
      if (minTotal !== null && Number.isFinite(minTotal)) totalRange.$gte = minTotal;
      if (maxTotal !== null && Number.isFinite(maxTotal)) totalRange.$lte = maxTotal;
      filter.total = totalRange;
    }

    if (mode === 'semantic' && q) {
      const queryEmbedding = await generateEmbedding(q);
      const candidates = await ExtractedRecordModel.find(filter)
        .populate('documentId', 'originalName fileType status')
        .limit(200)
        .lean();

      const scored = candidates
        .map((rec) => {
          const score =
            queryEmbedding.length > 0 && rec.embedding && rec.embedding.length === queryEmbedding.length
              ? cosineSimilarity(queryEmbedding, rec.embedding)
              : tokenSimilarity(q, rec.searchableText || `${rec.supplierName ?? ''} ${rec.invoiceNumber ?? ''}`);

          const { embedding: _drop, ...clean } = rec;
          return { ...clean, score: Math.round(score * 1000) / 1000 };
        })
        .filter((item) => item.score > 0.05)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      res.json({
        success: true,
        mode: queryEmbedding.length > 0 ? 'semantic_embedding' : 'semantic_token_fallback',
        results: scored,
      });
      return;
    }

    if (q) {
      const safeRegex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { invoiceNumber: safeRegex },
        { supplierName: safeRegex },
        { customerName: safeRegex },
        { searchableText: safeRegex },
      ];
    }

    const results = await ExtractedRecordModel.find(filter)
      .select('-embedding')
      .populate('documentId', 'originalName fileType status')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    res.json({ success: true, mode: 'keyword', results });
  } catch (err) {
    next(err);
  }
});

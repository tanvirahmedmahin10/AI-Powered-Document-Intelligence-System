import { Router } from 'express';
import { CrossVerificationModel } from './crossVerify.model.js';
import { runCrossVerificationAll } from './crossVerify.service.js';

export const crossVerifyRouter = Router();

crossVerifyRouter.get('/', async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.status === 'matched' || req.query.status === 'mismatch') {
      filter.status = req.query.status;
    }
    if (req.query.comparisonType === 'pdf_pdf' || req.query.comparisonType === 'pdf_excel') {
      filter.comparisonType = req.query.comparisonType;
    }

    const items = await CrossVerificationModel.find(filter)
      .populate('sourceDocumentId', 'originalName fileType')
      .populate('targetDocumentId', 'originalName fileType')
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();

    res.json({ success: true, results: items });
  } catch (err) {
    next(err);
  }
});

crossVerifyRouter.post('/run', async (_req, res, next) => {
  try {
    const results = await runCrossVerificationAll();
    res.json({
      success: true,
      count: results.length,
      mismatches: results.filter((r) => r.status === 'mismatch').length,
      results,
    });
  } catch (err) {
    next(err);
  }
});

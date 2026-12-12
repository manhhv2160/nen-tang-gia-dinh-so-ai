// Route nội bộ /internal/... (gateway không công khai)
import { Router } from 'express';
import { AuditController } from '../controllers/AuditController.js';
import { ReportBatchController } from '../controllers/ReportBatchController.js';

const router = Router();
router.post('/audit', AuditController.create);
router.get('/stats', AuditController.stats);

router.post('/report-snapshots', ReportBatchController.createSnapshot);
router.get('/report-snapshots/latest', ReportBatchController.latestSnapshot);
router.post('/export-jobs/:id/run', ReportBatchController.runExportJob);

export default router;

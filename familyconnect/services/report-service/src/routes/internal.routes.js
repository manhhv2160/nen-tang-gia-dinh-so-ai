// Route nội bộ /internal/... (gateway không công khai)
import { Router } from 'express';
import { AuditController } from '../controllers/AuditController.js';
import { ReportController } from '../controllers/ReportController.js';

const router = Router();
router.post('/audit', AuditController.create);
router.get('/stats', AuditController.stats);

// ETL/NiFi/worker nền ghi snapshot và xử lý export job (không nằm trên request nghiệp vụ đồng bộ)
router.post('/report-snapshots', ReportController.createSnapshot);
router.post('/report-snapshots/generate', ReportController.generateSnapshot);
router.get('/report-snapshots/latest', ReportController.latestSnapshot);
router.get('/export-jobs/pending', ReportController.listPendingExportJobs);
router.post('/export-jobs/:id/run', ReportController.runExportJob);

export default router;

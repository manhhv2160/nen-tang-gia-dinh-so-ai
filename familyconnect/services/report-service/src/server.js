import { closeEventBus } from '../../../shared/src/eventBus.js';
import app from './app.js';
import { startAuditConsumer } from './consumers/AuditConsumer.js';
import { ReportBatchService } from './services/ReportService.js';

const port = Number(process.env.PORT || 3007);

const server = app.listen(port, '0.0.0.0', () => {
    console.log(`report-service listening on port ${port}`);
});

// Consumer nhật ký chạy nền: broker chưa lên thì tự thử lại, không chặn HTTP API.
void startAuditConsumer();

// Đảm bảo bảng batch tồn tại (hỗ trợ DB đã init trước đó).
void ReportBatchService.ensureBatchTables().catch((err) => {
    console.error('[report-service] ensureBatchTables error:', err.message);
});

// Worker ETL nền (tuỳ chọn). Dùng cho container report-etl-worker.
// Không nằm trên đường xử lý request nghiệp vụ đồng bộ.
const WORKER_ENABLED = String(process.env.REPORT_ETL_WORKER || '').toLowerCase() === 'true';
const POLL_MS = Math.max(Number(process.env.REPORT_ETL_POLL_MS) || 30000, 5000);
const BATCH_SIZE = Math.min(Math.max(Number(process.env.REPORT_ETL_BATCH_SIZE) || 5, 1), 50);
let workerTimer = null;

async function runWorkerTick() {
    try {
        const out = await ReportBatchService.runPendingExportJobsOnce({ limit: BATCH_SIZE });
        if (out.processed > 0) console.log(`[report-etl-worker] processed=${out.processed}`);
    } catch (err) {
        console.error('[report-etl-worker] tick error:', err.message);
    }
}

if (WORKER_ENABLED) {
    console.log(`[report-etl-worker] enabled pollMs=${POLL_MS} batch=${BATCH_SIZE}`);
    void runWorkerTick();
    workerTimer = setInterval(runWorkerTick, POLL_MS);
}

function shutdown(signal) {
    console.log(`report-service nhận ${signal}, đang dừng...`);
    if (workerTimer) clearInterval(workerTimer);
    server.close(() => {
        void closeEventBus().finally(() => process.exit(0));
    });
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

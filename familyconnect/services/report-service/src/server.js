import { closeEventBus } from '../../../shared/src/eventBus.js';
import app from './app.js';
import { startAuditConsumer } from './consumers/AuditConsumer.js';

const port = Number(process.env.PORT || 3007);

const server = app.listen(port, '0.0.0.0', () => {
    console.log(`report-service listening on port ${port}`);
});

// Consumer nhật ký chạy nền: broker chưa lên thì tự thử lại, không chặn HTTP API.
void startAuditConsumer();

function shutdown(signal) {
    console.log(`report-service nhận ${signal}, đang dừng...`);
    server.close(() => {
        void closeEventBus().finally(() => process.exit(0));
    });
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

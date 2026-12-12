// Consumer nhật ký: nhận sự kiện audit từ RabbitMQ và ghi vào audit_log (FMLCN-85).
// Message hỏng hoặc không qua được kiểm tra dữ liệu sẽ bị nack và chuyển sang DLQ.
import { config } from '../config/index.js';
import { startConsumer } from '../../../../shared/src/eventBus.js';
import { AuditService } from '../services/AuditService.js';

const RETRY_MAX_MS = 15000;

export async function startAuditConsumer() {
    if (!config.rabbitmqUrl) {
        console.warn('[report-service] thiếu RABBITMQ_URL, không chạy consumer nhật ký');
        return null;
    }

    for (let attempt = 1; ; attempt += 1) {
        try {
            const channel = await startConsumer({
                url: config.rabbitmqUrl,
                exchange: config.auditExchange,
                routingKey: config.auditRoutingKey,
                queue: config.auditQueue,
                deadLetterExchange: config.auditDeadLetterExchange,
                deadLetterQueue: config.auditDeadLetterQueue,
                handler: (event) => AuditService.record(event),
            });
            console.log(`[report-service] consumer nhật ký sẵn sàng tại queue ${config.auditQueue}`);
            return channel;
        } catch (err) {
            const delay = Math.min(2000 * attempt, RETRY_MAX_MS);
            console.error(`[report-service] chưa kết nối RabbitMQ (lần ${attempt}): ${err.message}; thử lại sau ${delay} ms`);
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
}

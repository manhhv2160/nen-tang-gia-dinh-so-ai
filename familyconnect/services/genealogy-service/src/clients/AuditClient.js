import config from '../config/index.js';
import { publish } from '../../../../shared/src/eventBus.js';

export function sendAuditEvent({ userId, action, entityType, entityId, familyId }) {
    const body = {
        user_id: userId ?? null,
        action,
        entity_type: entityType,
        entity_id: entityId ?? null,
        family_id: familyId ?? null,
    };

    void forward(body);
}

// RabbitMQ là kênh chính; broker không xác nhận thì gửi HTTP dự phòng (FMLCN-85).
async function forward(body) {
    if (config.rabbitmqUrl) {
        const delivered = await publish(config.rabbitmqUrl, config.auditExchange, config.auditRoutingKey, body);
        if (delivered) return;
        console.error('[genealogy-service] RabbitMQ không xác nhận, gửi nhật ký bằng HTTP dự phòng');
    }

    try {
        const response = await fetch(`${config.reportUrl}/internal/audit`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(3000),
        });
        if (!response.ok) {
            throw new Error(`report-service returned HTTP ${response.status}`);
        }
        await response.arrayBuffer();
    } catch (error) {
        console.error('[genealogy-service] Failed to send audit event:', error.message);
    }
}

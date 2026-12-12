// Cấu hình từ biến môi trường
export const config = {
  port: Number(process.env.PORT || 3007),
  databaseUrl:
    process.env.DATABASE_URL || 'postgres://report_svc:report_dev_pw@localhost:5432/report_db',
  // Gọi service khác: đồng bộ, timeout 3 giây 
  timeoutMs: Number(process.env.INTERNAL_TIMEOUT_MS || 3000),
  urls: {
    auth: process.env.AUTH_URL || 'http://localhost:3001',
    genealogy: process.env.GENEALOGY_URL || 'http://localhost:3002',
    community: process.env.COMMUNITY_URL || 'http://localhost:3003',
    event: process.env.EVENT_URL || 'http://localhost:3004',
    heritage: process.env.HERITAGE_URL || 'http://localhost:3005',
  },
  // RabbitMQ: rỗng thì không chạy consumer, chỉ nhận audit qua HTTP /internal/audit.
  rabbitmqUrl: process.env.RABBITMQ_URL || '',
  auditExchange: process.env.AUDIT_EXCHANGE || 'familyconnect.events',
  auditRoutingKey: process.env.AUDIT_ROUTING_KEY || 'audit.log',
  auditQueue: process.env.AUDIT_QUEUE || 'report.audit',
  auditDeadLetterExchange: process.env.AUDIT_DLX || 'familyconnect.dlx',
  auditDeadLetterQueue: process.env.AUDIT_DLQ || 'report.audit.dlq',
};

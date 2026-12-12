export default {
  genealogyUrl: process.env.GENEALOGY_URL || 'http://localhost:3002',
  reportUrl: process.env.REPORT_URL || 'http://report-service:3007',
  // RabbitMQ: rỗng thì AuditClient gửi HTTP trực tiếp (test/local không cần broker).
  rabbitmqUrl: process.env.RABBITMQ_URL || '',
  auditExchange: process.env.AUDIT_EXCHANGE || 'familyconnect.events',
  auditRoutingKey: process.env.AUDIT_ROUTING_KEY || 'audit.log'
};

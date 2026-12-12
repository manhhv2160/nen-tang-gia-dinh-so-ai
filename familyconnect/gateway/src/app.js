const express = require('express');
const cors = require('cors');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const client = require('prom-client');
const swaggerDocument = require('./config/swagger.js');

const { verifyToken } = require('./middleware/auth.js');
const { setupProxies, setupHealthProxies } = require('./proxy/index.js');
const backupController = require('./controllers/BackupController.js');
const requestLogger = require('./middleware/requestLogger.js');
const { apiLimiter, loginLimiter } = require('./middleware/rateLimiter.js');
const errorHandler = require('./middleware/errorHandler.js');

const app = express();

// Thu thập metrics mặc định & HTTP request metrics cho Prometheus (FMLCN-83)
client.collectDefaultMetrics();

const httpRequestsTotal = new client.Counter({
    name: 'gateway_http_requests_total',
    help: 'Tổng số HTTP request đi qua API Gateway',
    labelNames: ['method', 'route', 'status_code']
});

const httpRequestDuration = new client.Histogram({
    name: 'gateway_http_request_duration_seconds',
    help: 'Thời gian xử lý request tại API Gateway (giây)',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2]
});

// Nhãn route: chỉ giữ chi tiết cho /api và /health, file tĩnh gom vào "static"
// để Prometheus không bị phình số lượng nhãn.
function metricRoute(req) {
    if (req.route) return req.route.path;
    if (req.path.startsWith('/api') || req.path.startsWith('/health')) {
        return req.path.split('/').slice(0, 4).join('/');
    }
    return 'static';
}

app.use((req, res, next) => {
    const start = process.hrtime();
    res.on('finish', () => {
        const diff = process.hrtime(start);
        const durationInSeconds = diff[0] + diff[1] / 1e9;
        const routePath = metricRoute(req);
        httpRequestsTotal.inc({ method: req.method, route: routePath, status_code: res.statusCode });
        httpRequestDuration.observe({ method: req.method, route: routePath, status_code: res.statusCode }, durationInSeconds);
    });
    next();
});

app.use(cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Total-Count', 'Content-Disposition']
}));

app.use(requestLogger);
// Chỉ giới hạn API; không tính static files hay health checks.
app.use('/api', apiLimiter);
app.use('/api/v1/auth/login', loginLimiter);

// Phục vụ thư mục web (frontend) tĩnh
app.use(express.static(path.join(__dirname, '../../web')));

// Không có favicon: trả 204 thay vì 401
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Xóa header giả x-user-*
app.use((req, res, next) => {
    for (const header in req.headers) {
        if (header.toLowerCase().startsWith('x-user-')) {
            delete req.headers[header];
        }
    }
    next();
});

// Chặn truy cập trực tiếp api nội bộ
app.use((req, res, next) => {
    if (req.path.includes('/internal/')) {
        return res.status(403).json({
            success: false,
            status_code: 403,
            message: 'Các đường dẫn internal không được truy cập công khai',
            data: null
        });
    }
    next();
});

// Tài liệu API Swagger UI tại /docs (FMLCN-83)
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Endpoint scrape metrics cho Prometheus (FMLCN-83)
app.get('/metrics', async (req, res) => {
    res.set('Content-Type', client.register.contentType);
    res.end(await client.register.metrics());
});

app.get('/health', (req, res) => res.status(200).json({ status: 'Gateway is OK' }));

// Chuyển tiếp health check tới từng service; các route này không yêu cầu JWT.
setupHealthProxies(app);

// Kiểm tra JWT
app.use(verifyToken);

app.get('/api/v1/admin/backup', backupController.requireSystemAdmin, backupController.downloadBackup);
app.post('/api/v1/admin/restore', backupController.requireSystemAdmin, backupController.restoreBackup);

// Chuyển tiếp request
setupProxies(app);
app.use(errorHandler);

module.exports = app;
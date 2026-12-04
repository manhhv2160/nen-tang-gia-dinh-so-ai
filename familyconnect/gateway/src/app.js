const express = require('express');
const cors = require('cors');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const client = require('prom-client');
const swaggerDocument = require('./config/swagger.js');

const { verifyToken } = require('./middleware/auth.js');
const { setupProxies, setupHealthProxies } = require('./proxy/index.js');
const requestLogger = require('./middleware/requestLogger.js');
const { apiLimiter, loginLimiter } = require('./middleware/rateLimiter.js');
const errorHandler = require('./middleware/errorHandler.js');

const app = express();

// Thu thập metrics mặc định cho Prometheus
client.collectDefaultMetrics();

app.use(cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:8080',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(requestLogger);
app.use(apiLimiter);
// Chỉ giới hạn API; không tính static files hay health checks.
app.use('/api', apiLimiter);
app.use('/api/v1/auth/login', loginLimiter);

// Phục vụ thư mục web (frontend) tĩnh
app.use(express.static(path.join(__dirname, '../../web')));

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

// Chuyển tiếp request
setupProxies(app);
app.use(errorHandler);

module.exports = app;
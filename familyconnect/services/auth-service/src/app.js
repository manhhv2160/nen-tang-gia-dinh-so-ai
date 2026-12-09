const express = require('express');
const cors = require('cors');
const registerMetricsRoute = require('../../../shared/src/metricsRoute.cjs');

const app = express();

registerMetricsRoute(app, 'auth-service');
app.use(cors());
app.use(express.json());

// API kiểm tra trạng thái sống của service
app.get('/health', (req, res) => res.status(200).json({
    success: true,
    status_code: 200,
    message: 'OK',
    data: {
        service: 'auth-service',
        status: 'UP',
        time: new Date().toISOString()
    }
}));

// 1. Khai báo route
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const userLookupRoutes = require('./routes/user-lookup.routes');
const internalRoutes = require('./routes/internal.routes');

// 2. Sử dụng route
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/user-lookup', userLookupRoutes);
app.use('/internal', internalRoutes);

// Middleware xử lý lỗi
app.use((err, req, res, next) => {
    console.error('[Auth Service Error]', err.stack);
    res.status(500).json({ message: 'Lỗi Auth Service nội bộ', error: err.message });
});

module.exports = app;
import express from 'express';
import { AppError } from '../../../shared/src/AppError.js';
import { ApiResponse } from '../../../shared/src/ApiResponse.js';
import { registerHealthRoute } from '../../../shared/src/healthRoute.js';
import registerMetricsRoute from '../../../shared/src/metricsRoute.cjs';
import { userContext } from '../../../shared/src/userContext.js';
import auditRoutes from './routes/audit.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import internalRoutes from './routes/internal.routes.js';
import reportRoutes from './routes/report.routes.js';

const app = express();

registerMetricsRoute(app, 'report-service');
app.use(express.json({ limit: '1mb' }));
app.use(userContext);
registerHealthRoute(app, 'report-service');
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/internal', internalRoutes);

app.use((req, res, next) => next(AppError.notFound('Route not found')));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 400 && error.type === 'entity.parse.failed') {
    return ApiResponse.error(res, 400, 'VALIDATION_ERROR', 'Invalid JSON body');
  }
  if (error.type === 'entity.too.large') {
    return ApiResponse.error(res, 413, 'PAYLOAD_TOO_LARGE', 'Payload too large');
  }
  return ApiResponse.fromError(res, error);
});

export default app;

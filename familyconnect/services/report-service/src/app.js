import express from 'express';
import { registerHealthRoute } from '../../../shared/src/healthRoute.js';
import registerMetricsRoute from '../../../shared/src/metricsRoute.cjs';

const app = express();

registerMetricsRoute(app, 'report-service');
registerHealthRoute(app, 'report-service');

export default app;

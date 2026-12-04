import express from 'express';
import { registerHealthRoute } from '../../../shared/src/healthRoute.js';
import { ApiResponse } from '../../../shared/src/ApiResponse.js';
import aiRoutes from './routes/ai.routes.js';

const app = express();
app.use(express.json());

registerHealthRoute(app, 'ai-service');

app.use('/api/ai', aiRoutes);

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return ApiResponse.error(res, 400, 'VALIDATION_ERROR', 'Invalid JSON body');
  }
  return ApiResponse.fromError(res, err);
});

export default app;

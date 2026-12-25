import express from 'express';
import { AppError } from '../../../shared/src/AppError.js';
import { ApiResponse } from '../../../shared/src/ApiResponse.js';
import { userContext } from '../../../shared/src/userContext.js';
import { registerHealthRoute } from '../../../shared/src/healthRoute.js';
import registerMetricsRoute from '../../../shared/src/metricsRoute.cjs';
import { cacheMiddleware } from './cache/redisCache.js';
import { conflict, notFound } from './utils/errors.js';
import branchRequestRoutes from './routes/branchRequest.routes.js';
import branchRoutes from './routes/branch.routes.js';
import familyRoutes from './routes/family.routes.js';
import internalRoutes from './routes/internal.routes.js';
import marriageRoutes from './routes/marriage.routes.js';
import memberRoutes from './routes/member.routes.js';
import relationshipRoutes, { relationQueryRouter } from './routes/relationship.routes.js';
import treeRoutes from './routes/tree.routes.js';

const app = express();

registerMetricsRoute(app, 'genealogy-service');
app.use(express.json({ limit: '1mb' }));
app.use(userContext);
registerHealthRoute(app, 'genealogy-service');
// Request status and catalog must always reflect current database state.
app.use('/api/branch-requests', branchRequestRoutes);
app.use(cacheMiddleware);
app.use('/api/families', familyRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/relationships', relationshipRoutes);
app.use('/api/marriages', marriageRoutes);
app.use('/api/tree', treeRoutes);
app.use('/api/relation-query', relationQueryRouter);
app.use('/internal', internalRoutes);

app.use((req, res, next) => next(notFound('Route not found')));
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === '23505') return ApiResponse.fromError(res, conflict());
    if (error.code === '23503') {
        return ApiResponse.fromError(res, AppError.validation({}));
    }
    if (error.status === 400 && error.type === 'entity.parse.failed') {
        return ApiResponse.fromError(res, AppError.validation({ body: 'must contain valid JSON' }));
    }
    if (error.type === 'entity.too.large') {
        return ApiResponse.fromError(res, AppError.payloadTooLarge());
    }
    return ApiResponse.fromError(res, error);
});

export default app;

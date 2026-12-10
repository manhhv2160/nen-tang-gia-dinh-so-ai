
import express from 'express';
import { registerHealthRoute } from '../../../shared/src/healthRoute.js';
import registerMetricsRoute from '../../../shared/src/metricsRoute.cjs';
import { userContext } from '../../../shared/src/userContext.js';
import { missing, errorHandler } from './utils.js';

import routes from './routes/event.routes.js';
import internal from './routes/internal.routes.js';
import rsvp from './routes/rsvp.routes.js';
import photos from './routes/photo.routes.js';

const app = express();

registerMetricsRoute(app, 'event-service');

app.use(express.json({ limit: '1mb' }));
app.use(userContext);

registerHealthRoute(app, 'event-service');

// API Routes
app.use('/internal', internal);
app.use('/api/events', photos);
app.use('/api/events', routes);
app.use('/api/rsvps', rsvp);

// Handle missing routes
app.use((req, res) => missing());

// Handle upload errors
app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
            success: false,
            status_code: 413,
            message: 'Image exceeds 10MB',
            data: null
        });
    }

    if (err.name === 'MulterError') {
        return res.status(400).json({
            success: false,
            status_code: 400,
            message: 'Invalid upload',
            data: null
        });
    }

    next(err);
});

// General error handler
app.use(errorHandler);

export default app;

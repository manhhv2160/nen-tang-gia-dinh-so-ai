import app from './app.js';
import { connectCache } from './cache/redisCache.js';
import config from './config/index.js';

connectCache().catch((error) => {
    console.error('[genealogy-service] Could not connect to Redis; caching is disabled until reconnect:', error);
});

app.listen(config.port, '0.0.0.0', () => {
    console.log(`genealogy-service listening on port ${config.port}`);
});

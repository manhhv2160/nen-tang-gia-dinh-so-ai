import { createHash } from 'node:crypto';
import { createClient } from 'redis';
import config from '../config/index.js';

const CACHE_VERSION_KEY = 'genealogy:cache:version';
const CACHE_TTL_SECONDS = 60;

const redisClient = createClient({ url: config.redisUrl });

redisClient.on('error', (error) => {
    console.error('[genealogy-service] Redis error:', error);
});

export function connectCache() {
    if (redisClient.isOpen) return Promise.resolve();
    return redisClient.connect();
}

function logCacheError(operation, error) {
    console.error(`[genealogy-service] Redis cache ${operation} failed:`, error);
}

export function createCacheMiddleware(client, ttlSeconds = CACHE_TTL_SECONDS) {
    return async function cacheMiddleware(req, res, next) {
        if (req.method !== 'GET') {
            if (client.isReady) {
                try {
                    await client.incr(CACHE_VERSION_KEY);
                } catch (error) {
                    logCacheError('invalidation', error);
                }
            }
            return next();
        }

        if (!client.isReady) return next();

        try {
            const version = await client.get(CACHE_VERSION_KEY) || '0';
            const userId = req.user?.userId || 'anonymous';
            const role = req.user?.role || 'GUEST';
            const digest = createHash('sha256')
                .update(`${userId}:${role}:${req.originalUrl}`)
                .digest('hex');
            const cacheKey = `genealogy:cache:${version}:${digest}`;
            const cached = await client.get(cacheKey);

            if (cached !== null) {
                const { statusCode, body } = JSON.parse(cached);
                return res.status(statusCode).json(body);
            }

            const sendJson = res.json.bind(res);
            res.json = (body) => {
                if (res.statusCode >= 200 && res.statusCode < 300 && client.isReady) {
                    try {
                        const value = JSON.stringify({ statusCode: res.statusCode, body });
                        if (value !== undefined) {
                            client.setEx(cacheKey, ttlSeconds, value)
                                .catch((error) => logCacheError('write', error));
                        }
                    } catch (error) {
                        logCacheError('serialization', error);
                    }
                }
                return sendJson(body);
            };

            return next();
        } catch (error) {
            logCacheError('read', error);
            return next();
        }
    };
}

export const cacheMiddleware = createCacheMiddleware(redisClient);

export async function invalidateCache() {
    if (!redisClient.isReady) return;
    try { await redisClient.incr(CACHE_VERSION_KEY); }
    catch (error) { logCacheError('invalidation', error); }
}

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import express from 'express';
import { createCacheMiddleware } from '../src/cache/redisCache.js';

const values = new Map();
let version = 0;
let reads = 0;
const fakeRedis = {
    isReady: true,
    async get(key) {
        return key === 'genealogy:cache:version' ? String(version) : values.get(key) ?? null;
    },
    async setEx(key, ttlSeconds, value) {
        assert.equal(ttlSeconds, 60);
        values.set(key, value);
    },
    async incr() {
        version += 1;
        return version;
    },
};

const app = express();
app.use(express.json());
app.use((req, res, next) => {
    req.user = {
        userId: req.headers['x-user-id'] || null,
        role: req.headers['x-user-role'] || 'GUEST',
    };
    next();
});
app.use(createCacheMiddleware(fakeRedis));
app.get('/members', (req, res) => {
    reads += 1;
    res.json({ userId: req.user.userId, reads });
});
app.post('/members', (req, res) => res.status(201).json({ created: true }));

const server = app.listen(0, '127.0.0.1');
const baseUrl = new Promise((resolve) => {
    server.once('listening', () => resolve(`http://127.0.0.1:${server.address().port}`));
});

after(async () => {
    await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    });
});

async function getMembers(userId) {
    const url = `${await baseUrl}/members?family_id=1`;
    return fetch(url, { headers: { 'x-user-id': userId, 'x-user-role': 'FAMILY_MEMBER' } });
}

test('caches GET responses per user and invalidates after writes', async () => {
    const first = await getMembers('42');
    assert.deepEqual(await first.json(), { userId: '42', reads: 1 });

    const cached = await getMembers('42');
    assert.deepEqual(await cached.json(), { userId: '42', reads: 1 });

    const isolated = await getMembers('43');
    assert.deepEqual(await isolated.json(), { userId: '43', reads: 2 });

    const write = await fetch(`${await baseUrl}/members`, { method: 'POST' });
    assert.equal(write.status, 201);

    const refreshed = await getMembers('42');
    assert.deepEqual(await refreshed.json(), { userId: '42', reads: 3 });
});

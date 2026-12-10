// Kiểm tra nhanh community-service sau khi chạy trong container.
// Chạy bên trong container:  node /tmp/smoke.mjs
// Chạy trên máy (đổi cổng):  SMOKE_URL=http://127.0.0.1:13003 node scripts/smoke-docker.mjs
//
// 4 ca này không cần genealogy-service:
//   - /health           : service sống
//   - thiếu danh tính   : 401 (chặn trước khi gọi genealogy)
//   - thiếu family_id   : 400 (validate trước khi gọi genealogy)
//   - bài không tồn tại : 404 (tìm DB trước khi gọi genealogy)
const BASE = process.env.SMOKE_URL || 'http://127.0.0.1:3003';
const MEMBER = { 'X-User-Id': '5', 'X-User-Role': 'FAMILY_MEMBER' };

let failed = 0;

async function call(method, path, { headers = MEMBER, body } = {}) {
    const res = await fetch(BASE + path, {
        method,
        headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* body rỗng */ }
    return { status: res.status, json };
}

function check(name, expected, r, ok, note = '') {
    if (!ok) failed++;
    console.log(`${ok ? 'ĐẠT ' : 'HỎNG'} | ${String(expected).padEnd(3)} | ${String(r.status).padEnd(3)} | ${name}${note ? ' — ' + note : ''}`);
}

const health = await call('GET', '/health', { headers: {} });
check('GET /health', 200, health, health.status === 200 && health.json?.data?.status === 'UP', health.json?.data?.status);

const noAuth = await call('GET', '/api/posts?family_id=1', { headers: {} });
check('GET /api/posts (không danh tính)', 401, noAuth, noAuth.status === 401 && noAuth.json?.data?.code === 'UNAUTHENTICATED');

const noFamily = await call('GET', '/api/posts');
check('GET /api/posts (thiếu family_id)', 400, noFamily, noFamily.status === 400 && !!noFamily.json?.data?.fields?.family_id);

const missing = await call('GET', '/api/posts/999999');
check('GET /api/posts/999999', 404, missing, missing.status === 404 && missing.json?.data?.code === 'NOT_FOUND');

console.log(failed === 0 ? `\nKẾT LUẬN: 4/4 ĐẠT — container hoạt động đúng` : `\nKẾT LUẬN: ${failed} ca HỎNG`);
process.exit(failed === 0 ? 0 : 1);

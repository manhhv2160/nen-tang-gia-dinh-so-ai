// FMLCN-71 — Kiểm thử community-service theo 4 nhóm:
//   1. ĐÚNG            : luồng chuẩn, dữ liệu hợp lệ -> 2xx, trả đúng dữ liệu
//   2. SAI             : tài nguyên không tồn tại / thao tác sai -> 404
//   3. PHÂN QUYỀN      : thiếu danh tính, sai vai trò, khác dòng họ, không phải tác giả
//   4. DỮ LIỆU KHÔNG HỢP LỆ : thiếu trường, sai kiểu, sai enum, vượt giới hạn, JSON hỏng -> 400
//
// Cách chạy (cần PostgreSQL thật, bảng post/comment/reaction sẽ bị xoá và tạo lại):
//   TEST_DATABASE_URL=postgres://community_svc:community_dev_pw@localhost:5432/community_test npm test
// hoặc chỉ chạy riêng tệp này:
//   node --test test/fmlcn-71.test.js
//
// genealogy-service và report-service được thay bằng server giả trong cùng tiến trình,
// nên không cần Docker và không phụ thuộc service của người khác.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import pg from 'pg';

const DB_URL = process.env.TEST_DATABASE_URL;
const skip = DB_URL ? false : 'đặt TEST_DATABASE_URL để chạy kiểm thử với PostgreSQL';
const SCHEMA_FILE = fileURLToPath(new URL('../../../db/init/30-community.sql', import.meta.url));

/* ---------- Danh tính giả (genealogy-service xác nhận membership) ---------- */
const MEMBERSHIPS = {
    5: [{ family_id: '1', member_id: '1', is_verified: true }],  // thành viên đã xác minh, dòng họ 1
    6: [{ family_id: '1', member_id: '2', is_verified: true }],  // thành viên khác, cùng dòng họ 1
    7: [{ family_id: '2', member_id: '3', is_verified: true }],  // người dòng họ 2
    8: [{ family_id: '1', member_id: '4', is_verified: false }], // chưa xác minh
};

const AUTHOR = { 'X-User-Id': '5', 'X-User-Role': 'FAMILY_MEMBER' };
const MEMBER2 = { 'X-User-Id': '6', 'X-User-Role': 'FAMILY_MEMBER' };
const OUTSIDER = { 'X-User-Id': '7', 'X-User-Role': 'FAMILY_MEMBER' };
const UNVERIFIED = { 'X-User-Id': '8', 'X-User-Role': 'FAMILY_MEMBER' };
const GUEST = { 'X-User-Id': '5', 'X-User-Role': 'GUEST' };
const BAD_ID = { 'X-User-Id': 'abc', 'X-User-Role': 'FAMILY_MEMBER' };
const ADMIN = { 'X-User-Id': '9', 'X-User-Role': 'SYSTEM_ADMIN' };

let db;
let app;
let base;
let stub;
const auditEvents = [];

let postId;
let commentId;
let reactionId;

/* ---------- Gọi API ---------- */
async function api(method, path, { headers = AUTHOR, body, rawBody } = {}) {
    const hasBody = body !== undefined || rawBody !== undefined;
    const res = await fetch(base + path, {
        method,
        headers: { ...headers, ...(hasBody ? { 'content-type': 'application/json' } : {}) },
        body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* có ca kiểm thử body không phải JSON */ }
    return { status: res.status, json, headers: res.headers };
}

/** Mọi phản hồi phải theo khuôn chung { success, status_code, message, data }. */
function assertEnvelope(r) {
    assert.equal(typeof r.json?.success, 'boolean', 'thiếu success');
    assert.equal(r.json.status_code, r.status, 'status_code phải bằng mã HTTP');
    assert.equal(typeof r.json.message, 'string', 'message phải là chuỗi');
    assert.ok('data' in r.json, 'thiếu data');
}

/* ---------- Bảng kết quả in ra cuối lần chạy (dùng để chụp ảnh bằng chứng) ---------- */
const results = [];

function cut(text, max) {
    const s = String(text ?? '').replace(/\s+/g, ' ');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function printTable() {
    const cols = ['STT', 'NHÓM', 'TRƯỜNG HỢP', 'KỲ VỌNG', 'THỰC TẾ', 'KQ'];
    const rows = results.map((r, i) => [
        String(i + 1), r.group, r.title, r.expected, r.actual, r.ok ? 'ĐẠT' : 'HỎNG',
    ]);
    const width = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length)));
    const bar = '+' + width.map((w) => '-'.repeat(w + 2)).join('+') + '+';
    const render = (cells) => '| ' + cells.map((c, i) => c.padEnd(width[i])).join(' | ') + ' |';

    const line = (s = '') => process.stdout.write(s + '\n');
    line('');
    line('='.repeat(bar.length));
    line(`FMLCN-71 — KẾT QUẢ KIỂM THỬ community-service  (${new Date().toLocaleString('vi-VN')})`);
    line('='.repeat(bar.length));
    line(bar);
    line(render(cols));
    line(bar);
    for (const row of rows) line(render(row));
    line(bar);

    const pass = results.filter((r) => r.ok).length;
    const fail = results.length - pass;
    const groups = [...new Set(results.map((r) => r.group))];
    line('');
    for (const g of groups) {
        const items = results.filter((r) => r.group === g);
        line(`  ${g.padEnd(24)} ${String(items.filter((r) => r.ok).length).padStart(2)}/${String(items.length).padEnd(2)} đạt`);
    }
    line('');
    line(`  TỔNG: ${results.length} ca  |  ĐẠT: ${pass}  |  HỎNG: ${fail}  ->  ${fail === 0 ? 'ĐẠT TOÀN BỘ' : 'CÓ CA HỎNG'}`);
    line('');
}

/**
 * Khai báo 1 ca kiểm thử.
 * @param {string} group    tên nhóm (ĐÚNG / SAI / PHÂN QUYỀN / DỮ LIỆU KHÔNG HỢP LỆ)
 * @param {string} title    mô tả ngắn
 * @param {string} expected kỳ vọng
 * @param {() => Promise<string>} run  chạy và trả về mô tả thực tế
 */
function tc(group, title, expected, run) {
    test(`[${group}] ${title}`, { skip }, async () => {
        const item = { group, title, expected, actual: '', ok: false };
        try {
            item.actual = cut(await run(), 46);
            item.ok = true;
        } catch (err) {
            item.actual = cut(err?.message ?? String(err), 46);
            results.push(item);
            throw err;
        }
        results.push(item);
    });
}

/* ---------- Khởi tạo ---------- */
before(async () => {
    if (skip) return;

    db = new pg.Client({ connectionString: DB_URL });
    await db.connect();
    const schema = readFileSync(SCHEMA_FILE, 'utf8')
        .replace(/^\uFEFF/, '')
        .replace(/^\s*\\connect.*$/gm, '');
    await db.query('DROP TABLE IF EXISTS reaction, comment, post CASCADE');
    await db.query(schema);

    stub = createServer((req, res) => {
        const url = new URL(req.url, 'http://stub');
        if (url.pathname === '/internal/memberships') {
            const userId = url.searchParams.get('user_id');
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                status_code: 200,
                message: 'OK',
                data: { user_id: userId, memberships: MEMBERSHIPS[userId] ?? [] },
            }));
            return;
        }
        if (url.pathname === '/internal/audit' && req.method === 'POST') {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
                auditEvents.push(JSON.parse(raw));
                res.writeHead(202, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ success: true, status_code: 202, message: 'Accepted', data: null }));
            });
            return;
        }
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: false, status_code: 404, message: 'Not found', data: { code: 'NOT_FOUND' } }));
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const stubUrl = `http://127.0.0.1:${stub.address().port}`;

    process.env.DATABASE_URL = DB_URL;
    process.env.GENEALOGY_URL = stubUrl;
    process.env.REPORT_URL = stubUrl;
    const { default: expressApp } = await import('../src/app.js');
    app = expressApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => app.once('listening', resolve));
    base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
    if (skip) return;
    if (app) await new Promise((resolve) => app.close(resolve));
    if (stub) await new Promise((resolve) => stub.close(resolve));
    if (db) await db.end();
    printTable();
});

/* =========================================================================
 * NHÓM 1 — ĐÚNG
 * ========================================================================= */
tc('ĐÚNG', 'GET /health', '200, status=UP', async () => {
    const r = await api('GET', '/health', { headers: {} });
    assert.equal(r.status, 200);
    assertEnvelope(r);
    assert.equal(r.json.data.status, 'UP');
    return `200, ${r.json.data.service} UP`;
});

tc('ĐÚNG', 'POST /api/posts tạo bài đủ trường', '201 + post_id', async () => {
    const r = await api('POST', '/api/posts', {
        body: { family_id: '1', post_type: 'NEWS', title: 'Họp mặt cuối năm', content: 'Mời cả nhà 20h thứ bảy.' },
    });
    assert.equal(r.status, 201);
    assertEnvelope(r);
    assert.equal(r.json.data.family_id, '1');
    assert.equal(r.json.data.post_type, 'NEWS');
    assert.equal(r.json.data.user_id, '5');
    postId = r.json.data.post_id;
    assert.ok(postId);
    return `201, post_id=${postId}, NEWS`;
});

tc('ĐÚNG', 'GET /api/posts?family_id=1', '200 + X-Total-Count', async () => {
    const r = await api('GET', '/api/posts?family_id=1');
    assert.equal(r.status, 200);
    assertEnvelope(r);
    assert.ok(Array.isArray(r.json.data));
    assert.ok(r.json.data.length >= 1);
    assert.notEqual(r.headers.get('x-total-count'), null);
    return `200, ${r.json.data.length} bài, total=${r.headers.get('x-total-count')}`;
});

tc('ĐÚNG', 'GET /api/posts/:id', '200 đúng bài', async () => {
    const r = await api('GET', `/api/posts/${postId}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.post_id, postId);
    return `200, post_id=${postId}`;
});

tc('ĐÚNG', 'PATCH /api/posts/:id (tác giả)', '200 nội dung mới', async () => {
    const r = await api('PATCH', `/api/posts/${postId}`, { body: { content: 'Mời cả nhà 19h thứ bảy.' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.content, 'Mời cả nhà 19h thứ bảy.');
    return '200, content đã đổi';
});

tc('ĐÚNG', 'POST /api/comments', '201 + comment_id', async () => {
    const r = await api('POST', '/api/comments', { headers: MEMBER2, body: { post_id: postId, content: 'Em tham gia ạ.' } });
    assert.equal(r.status, 201);
    assertEnvelope(r);
    assert.equal(r.json.data.post_id, postId);
    commentId = r.json.data.comment_id;
    assert.ok(commentId);
    return `201, comment_id=${commentId}`;
});

tc('ĐÚNG', 'GET /api/comments?post_id=', '200 danh sách', async () => {
    const r = await api('GET', `/api/comments?post_id=${postId}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.length, 1);
    return `200, ${r.json.data.length} bình luận`;
});

tc('ĐÚNG', 'POST /api/reactions: tạo rồi đổi loại', '201 -> 200 giữ reaction_id', async () => {
    const first = await api('POST', '/api/reactions', { body: { post_id: postId, reaction_type: 'LOVE' } });
    assert.equal(first.status, 201);
    reactionId = first.json.data.reaction_id;
    const second = await api('POST', '/api/reactions', { body: { post_id: postId, reaction_type: 'LIKE' } });
    assert.equal(second.status, 200);
    assert.equal(second.json.data.reaction_id, reactionId);
    assert.equal(second.json.data.reaction_type, 'LIKE');
    return `201->200, id=${reactionId} giữ nguyên`;
});

tc('ĐÚNG', 'GET /api/reactions?post_id=', '200, 1 cảm xúc/người', async () => {
    const r = await api('GET', `/api/reactions?post_id=${postId}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.length, 1);
    return `200, ${r.json.data.length} cảm xúc`;
});

tc('ĐÚNG', 'GET /internal/stats?family_id=1', '200 đúng số liệu', async () => {
    const r = await api('GET', '/internal/stats?family_id=1', { headers: {} });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.posts_count, 1);
    assert.equal(r.json.data.comments_count, 1);
    assert.equal(r.json.data.reactions_count, 1);
    assert.equal(r.json.data.posts_by_type.NEWS, 1);
    return '200, 1 bài / 1 BL / 1 CX';
});

tc('ĐÚNG', 'GET /internal/activity?family_id=1&limit=5', '200, mới nhất trước', async () => {
    const r = await api('GET', '/internal/activity?family_id=1&limit=5', { headers: {} });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.length >= 2);
    const times = r.json.data.map((x) => new Date(x.created_at).getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    return `200, ${r.json.data.length} hoạt động`;
});

tc('ĐÚNG', 'SYSTEM_ADMIN đọc dòng họ khác', '200 (bỏ qua membership)', async () => {
    const r = await api('GET', '/api/posts?family_id=2', { headers: ADMIN });
    assert.equal(r.status, 200);
    return `200, ${r.json.data.length} bài`;
});

tc('ĐÚNG', 'SYSTEM_ADMIN sửa bài người khác', '200 (quyền quản trị)', async () => {
    const r = await api('PATCH', `/api/posts/${postId}`, { headers: ADMIN, body: { title: 'Họp mặt (admin sửa)' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.title, 'Họp mặt (admin sửa)');
    return '200, đã sửa bởi admin';
});

/* =========================================================================
 * NHÓM 2 — SAI (tài nguyên không tồn tại)
 * ========================================================================= */
tc('SAI', 'GET /api/posts/999999', '404 NOT_FOUND', async () => {
    const r = await api('GET', '/api/posts/999999');
    assert.equal(r.status, 404);
    assert.equal(r.json.data.code, 'NOT_FOUND');
    assertEnvelope(r);
    return '404 NOT_FOUND';
});

tc('SAI', 'PATCH /api/posts/999999', '404 NOT_FOUND', async () => {
    const r = await api('PATCH', '/api/posts/999999', { body: { content: 'x' } });
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('SAI', 'DELETE /api/posts/999999', '404 NOT_FOUND', async () => {
    const r = await api('DELETE', '/api/posts/999999');
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('SAI', 'POST /api/comments với post_id không tồn tại', '404 NOT_FOUND', async () => {
    const r = await api('POST', '/api/comments', { body: { post_id: '999999', content: 'x' } });
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('SAI', 'GET /api/comments?post_id=999999', '404 NOT_FOUND', async () => {
    const r = await api('GET', '/api/comments?post_id=999999');
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('SAI', 'GET /api/reactions?post_id=999999', '404 NOT_FOUND', async () => {
    const r = await api('GET', '/api/reactions?post_id=999999');
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('SAI', 'route không tồn tại', '404 theo khuôn chung', async () => {
    const r = await api('GET', '/api/khong-co');
    assert.equal(r.status, 404);
    assertEnvelope(r);
    assert.equal(r.json.success, false);
    return '404, envelope hợp lệ';
});

/* =========================================================================
 * NHÓM 3 — PHÂN QUYỀN
 * ========================================================================= */
tc('PHÂN QUYỀN', 'không gửi header danh tính', '401 UNAUTHENTICATED', async () => {
    const r = await api('GET', '/api/posts?family_id=1', { headers: {} });
    assert.equal(r.status, 401);
    assert.equal(r.json.data.code, 'UNAUTHENTICATED');
    return '401 UNAUTHENTICATED';
});

tc('PHÂN QUYỀN', 'X-User-Id sai định dạng (abc)', '401 (coi như chưa đăng nhập)', async () => {
    const r = await api('GET', '/api/posts?family_id=1', { headers: BAD_ID });
    assert.equal(r.status, 401);
    return '401 UNAUTHENTICATED';
});

tc('PHÂN QUYỀN', 'vai trò GUEST', '403 FORBIDDEN', async () => {
    const r = await api('GET', '/api/posts?family_id=1', { headers: GUEST });
    assert.equal(r.status, 403);
    assert.equal(r.json.data.code, 'FORBIDDEN');
    return '403 FORBIDDEN';
});

tc('PHÂN QUYỀN', 'thành viên chưa xác minh', '403 FORBIDDEN', async () => {
    const r = await api('GET', '/api/posts?family_id=1', { headers: UNVERIFIED });
    assert.equal(r.status, 403);
    assert.equal(r.json.data.code, 'FORBIDDEN');
    return '403 (is_verified=false)';
});

tc('PHÂN QUYỀN', 'người dòng họ khác đọc bài', '403 FORBIDDEN', async () => {
    const r = await api('GET', '/api/posts?family_id=1', { headers: OUTSIDER });
    assert.equal(r.status, 403);
    return '403 (không thuộc dòng họ)';
});

tc('PHÂN QUYỀN', 'người dòng họ khác bình luận', '403 FORBIDDEN', async () => {
    const r = await api('POST', '/api/comments', { headers: OUTSIDER, body: { post_id: postId, content: 'x' } });
    assert.equal(r.status, 403);
    return '403 (không thuộc dòng họ)';
});

tc('PHÂN QUYỀN', 'sửa bài của người khác', '403 FORBIDDEN', async () => {
    const r = await api('PATCH', `/api/posts/${postId}`, { headers: MEMBER2, body: { content: 'sửa trộm' } });
    assert.equal(r.status, 403);
    return '403 (không phải tác giả)';
});

tc('PHÂN QUYỀN', 'xoá bài của người khác', '403 FORBIDDEN', async () => {
    const r = await api('DELETE', `/api/posts/${postId}`, { headers: MEMBER2 });
    assert.equal(r.status, 403);
    return '403 (không phải tác giả)';
});

tc('PHÂN QUYỀN', 'sửa bình luận của người khác', '403 FORBIDDEN', async () => {
    const r = await api('PATCH', `/api/comments/${commentId}`, { headers: AUTHOR, body: { content: 'x' } });
    assert.equal(r.status, 403);
    return '403 (không phải tác giả)';
});

tc('PHÂN QUYỀN', 'xoá bình luận của người khác', '403 FORBIDDEN', async () => {
    const r = await api('DELETE', `/api/comments/${commentId}`, { headers: AUTHOR });
    assert.equal(r.status, 403);
    return '403 (không phải tác giả)';
});

tc('PHÂN QUYỀN', 'xoá cảm xúc của người khác', '403 FORBIDDEN', async () => {
    const r = await api('DELETE', `/api/reactions/${reactionId}`, { headers: MEMBER2 });
    assert.equal(r.status, 403);
    return '403 (không phải chủ cảm xúc)';
});

tc('PHÂN QUYỀN', 'tạo bài vào dòng họ khác', '403 FORBIDDEN', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '2', content: 'x' } });
    assert.equal(r.status, 403);
    return '403 (không thuộc dòng họ)';
});

/* =========================================================================
 * NHÓM 4 — DỮ LIỆU KHÔNG HỢP LỆ
 * ========================================================================= */
tc('DỮ LIỆU KHÔNG HỢP LỆ', 'thiếu family_id', '400, fields.family_id', async () => {
    const r = await api('GET', '/api/posts');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.family_id);
    return '400, fields.family_id';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'family_id không phải số (abc)', '400', async () => {
    const r = await api('GET', '/api/posts?family_id=abc');
    assert.equal(r.status, 400);
    return '400, family_id không hợp lệ';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'family_id = 0', '400 (phải > 0)', async () => {
    const r = await api('GET', '/api/posts?family_id=0');
    assert.equal(r.status, 400);
    return '400, phải là số dương';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'post_type ngoài enum (SPAM)', '400, fields.post_type', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '1', post_type: 'SPAM', content: 'x' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.post_type);
    return '400, post_type sai enum';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'content rỗng / toàn khoảng trắng', '400, fields.content', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '1', content: '   ' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.content);
    return '400, content bắt buộc';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'content dài quá 10.000 ký tự', '400, vượt độ dài', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '1', content: 'a'.repeat(10001) } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.content);
    return '400, > 10000 ký tự';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'title dài quá 255 ký tự', '400, vượt độ dài', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '1', title: 'a'.repeat(256), content: 'x' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.title);
    return '400, > 255 ký tự';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'title sai kiểu (số)', '400, phải là chuỗi', async () => {
    const r = await api('POST', '/api/posts', { body: { family_id: '1', title: 123, content: 'x' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.title);
    return '400, title không phải chuỗi';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'body không phải JSON hợp lệ', '400 VALIDATION_ERROR', async () => {
    const r = await api('POST', '/api/posts', { rawBody: '{bad json' });
    assert.equal(r.status, 400);
    assert.equal(r.json.data.code, 'VALIDATION_ERROR');
    return '400 VALIDATION_ERROR';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'body là mảng thay vì object', '400', async () => {
    const r = await api('POST', '/api/posts', { body: [1, 2, 3] });
    assert.equal(r.status, 400);
    return '400, body phải là object';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'PATCH không gửi trường nào', '400', async () => {
    const r = await api('PATCH', `/api/posts/${postId}`, { body: {} });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.body);
    return '400, thiếu trường cần sửa';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'bình luận dài quá 5.000 ký tự', '400, vượt độ dài', async () => {
    const r = await api('POST', '/api/comments', { body: { post_id: postId, content: 'a'.repeat(5001) } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.content);
    return '400, > 5000 ký tự';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'thiếu post_id khi bình luận', '400, fields.post_id', async () => {
    const r = await api('POST', '/api/comments', { body: { content: 'x' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.post_id);
    return '400, thiếu post_id';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'reaction_type ngoài enum (SMILE)', '400, fields.reaction_type', async () => {
    const r = await api('POST', '/api/reactions', { body: { post_id: postId, reaction_type: 'SMILE' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.reaction_type);
    return '400, reaction_type sai enum';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'thiếu post_id khi thả cảm xúc', '400, fields.post_id', async () => {
    const r = await api('POST', '/api/reactions', { body: { reaction_type: 'LIKE' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.post_id);
    return '400, thiếu post_id';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'limit = 0', '400 (1..100)', async () => {
    const r = await api('GET', '/api/posts?family_id=1&limit=0');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.limit);
    return '400, limit ngoài 1..100';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'limit = 101', '400 (1..100)', async () => {
    const r = await api('GET', '/api/posts?family_id=1&limit=101');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.limit);
    return '400, limit ngoài 1..100';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'offset = -1', '400 (>= 0)', async () => {
    const r = await api('GET', '/api/posts?family_id=1&offset=-1');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.offset);
    return '400, offset âm';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'id trên URL không phải số (abc)', '400', async () => {
    const r = await api('GET', '/api/posts/abc');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.id);
    return '400, id không hợp lệ';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', 'id vượt giới hạn BIGINT', '400', async () => {
    const r = await api('GET', '/api/posts/9223372036854775808');
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.id);
    return '400, vượt BIGINT';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', '/internal/activity family_id = abc', '400, fields.family_id', async () => {
    const r = await api('GET', '/internal/activity?family_id=abc', { headers: {} });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.family_id);
    return '400, family_id không hợp lệ';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', '/internal/activity limit = 99', '400 (1..50)', async () => {
    const r = await api('GET', '/internal/activity?family_id=1&limit=99', { headers: {} });
    assert.equal(r.status, 400);
    assert.ok(r.json.data.fields.limit);
    return '400, limit ngoài 1..50';
});

tc('DỮ LIỆU KHÔNG HỢP LỆ', '/internal/stats family_id = abc', '400', async () => {
    const r = await api('GET', '/internal/stats?family_id=abc', { headers: {} });
    assert.equal(r.status, 400);
    return '400, family_id không hợp lệ';
});

/* =========================================================================
 * DỌN DẸP — xoá đúng thứ tự, kiểm tra xoá lần 2 trả 404
 * ========================================================================= */
tc('ĐÚNG', 'DELETE /api/comments/:id (tác giả)', '200', async () => {
    const r = await api('DELETE', `/api/comments/${commentId}`, { headers: MEMBER2 });
    assert.equal(r.status, 200);
    assert.equal(r.json.data, null);
    return '200, data=null';
});

tc('ĐÚNG', 'DELETE /api/reactions/:id (chủ cảm xúc)', '200', async () => {
    const r = await api('DELETE', `/api/reactions/${reactionId}`, { headers: AUTHOR });
    assert.equal(r.status, 200);
    return '200, data=null';
});

tc('ĐÚNG', 'DELETE /api/posts/:id (tác giả)', '200', async () => {
    const r = await api('DELETE', `/api/posts/${postId}`);
    assert.equal(r.status, 200);
    return '200, data=null';
});

tc('SAI', 'DELETE lại bài vừa xoá', '404 NOT_FOUND', async () => {
    const r = await api('DELETE', `/api/posts/${postId}`);
    assert.equal(r.status, 404);
    return '404 NOT_FOUND';
});

tc('ĐÚNG', 'dữ liệu đã xoá sạch (kiểm tra DB)', '0 bài / 0 BL / 0 CX', async () => {
    const { rows } = await db.query(
        `SELECT (SELECT COUNT(*)::int FROM post) AS posts,
                (SELECT COUNT(*)::int FROM comment) AS comments,
                (SELECT COUNT(*)::int FROM reaction) AS reactions`,
    );
    assert.deepEqual(rows[0], { posts: 0, comments: 0, reactions: 0 });
    return '0 / 0 / 0';
});

// Demo API thật của community-service cho 4 thẻ FMLCN-45 → 48.
//
// Dùng PostgreSQL đã cài trên máy (cổng 5432) và code ngay trong thư mục repo
// (không cần Docker, không cần mạng).
//
//   node demo/demo-api.mjs 45
//   node demo/demo-api.mjs 46
//   node demo/demo-api.mjs 47
//   node demo/demo-api.mjs 48
//
// Script tự:
//   1. tạo lại 3 bảng post/comment/reaction trong database community_demo
//   2. dựng genealogy-service + report-service GIẢ (cùng tiến trình)
//   3. chạy community-service THẬT ở cổng 3903
//   4. gọi API thật và in từng dòng kết quả
//
// Biến môi trường tuỳ chọn:
//   DEMO_DATABASE_URL  (mặc định postgres://community_svc:community_dev_pw@localhost:5432/community_demo)
//   DEMO_PORT          (mặc định 3903)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PRODUCT = path.resolve(HERE, '..', 'familyconnect');
const SERVICE = path.join(PRODUCT, 'services', 'community-service');
const SCHEMA_FILE = path.join(PRODUCT, 'db', 'init', '30-community.sql');
const TICKET = (process.argv[2] || '').trim();
const DB_URL = process.env.DEMO_DATABASE_URL
    || 'postgres://community_svc:community_dev_pw@localhost:5432/community_demo';
const PORT = Number(process.env.DEMO_PORT || 3903);

const line = (s = '') => process.stdout.write(s + '\n');
const box = (title) => {
    line('');
    line('='.repeat(78));
    line(title);
    line('='.repeat(78));
};

/* ---------- Thành viên giả do genealogy-service trả về ---------- */
const MEMBERSHIPS = {
    5: [{ family_id: '1', member_id: '1', is_verified: true }],
    6: [{ family_id: '1', member_id: '2', is_verified: true }],
    7: [{ family_id: '2', member_id: '3', is_verified: true }],
    8: [{ family_id: '1', member_id: '4', is_verified: false }],
};
const auditEvents = [];
let stub;
let child;
let base;

async function main() {
    if (!fs.existsSync(path.join(SERVICE, 'node_modules', 'pg'))) {
        throw new Error('Chua co node_modules. Chay:  cd familyconnect/services/community-service  ->  npm install');
    }
    const require = createRequire(path.join(SERVICE, 'package.json'));
    const pg = require('pg');

    // 1. Kết nối database + tạo lại bảng
    const db = new pg.Client({ connectionString: DB_URL, connectionTimeoutMillis: 3000 });
    try {
        await db.connect();
    } catch (err) {
        throw new Error(
            'Khong ket noi duoc PostgreSQL (' + err.message + ').\n'
            + '   Kiem tra: 1) da chay C:\\Users\\ADMIN\\pgsql\\start-pg.cmd chua\n'
            + '            2) da chay db\\dev\\setup-db.cmd chua (tao database community_demo)',
        );
    }
    const schema = fs.readFileSync(SCHEMA_FILE, 'utf8')
        .replace(/^\uFEFF/, '').replace(/^\s*\\connect.*$/gm, '');
    await db.query('DROP TABLE IF EXISTS reaction, comment, post CASCADE');
    await db.query(schema);
    await db.end();

    // 2. genealogy-service + report-service giả
    stub = createServer((req, res) => {
        const url = new URL(req.url, 'http://stub');
        if (url.pathname === '/internal/memberships') {
            const id = url.searchParams.get('user_id');
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ success: true, status_code: 200, message: 'OK',
                data: { user_id: id, memberships: MEMBERSHIPS[id] ?? [] } }));
            return;
        }
        if (url.pathname === '/internal/audit' && req.method === 'POST') {
            let raw = '';
            req.on('data', (c) => { raw += c; });
            req.on('end', () => {
                try { auditEvents.push(JSON.parse(raw)); } catch { auditEvents.push({ raw }); }
                res.writeHead(202, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ success: true, status_code: 202, message: 'Accepted', data: null }));
            });
            return;
        }
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: false, status_code: 404, message: 'Not found', data: null }));
    });
    await new Promise((r) => stub.listen(0, '127.0.0.1', r));
    const stubUrl = `http://127.0.0.1:${stub.address().port}`;

    // 3. Chạy community-service thật
    child = spawn(process.execPath, ['src/server.js'], {
        cwd: SERVICE,
        env: { ...process.env, PORT: String(PORT), DATABASE_URL: DB_URL, GENEALOGY_URL: stubUrl, REPORT_URL: stubUrl },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('exit', (code) => {
        if (code && code !== 0 && code !== 1) line('[service] thoat voi ma ' + code + '\n' + stderr.slice(0, 500));
    });
    base = `http://127.0.0.1:${PORT}`;
    await waitHealth(stderr);

    box(`FMLCN-${TICKET} - community-service | code trong repo | ${new Date().toLocaleString('vi-VN')}`);
    await SCENARIOS[TICKET]();
    line('');
    line('Ket thuc. Nhan Enter de tat service...');
    await waitEnter();
    await shutdown(0);
}

async function waitHealth(stderrRef) {
    for (let i = 0; i < 80; i++) {
        try {
            const r = await fetch(base + '/health');
            if (r.ok) return;
        } catch { /* chua len */ }
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('community-service khong khoi dong duoc.\n' + String(stderrRef).slice(0, 800));
}

function waitEnter() {
    return new Promise((resolve) => {
        if (!process.stdin.isTTY) return resolve();
        process.stdin.resume();
        process.stdin.once('data', resolve);
    });
}

async function shutdown(code) {
    try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8' }); } catch { /* ignore */ }
    if (stub) await new Promise((r) => stub.close(r));
    process.exit(code);
}

/* ---------- Gọi API và in kết quả ---------- */
function short(value) {
    if (Array.isArray(value)) return `[${value.length} phần tử]`;
    if (value === null) return 'null';
    if (typeof value !== 'object') return String(value);
    const keys = Object.keys(value);
    const parts = keys.slice(0, 4).map((k) => {
        const v = value[k];
        let text;
        if (Array.isArray(v)) text = `[${v.length}]`;
        else if (v && typeof v === 'object') {
            const s = JSON.stringify(v);
            text = s.length <= 70 ? s : '{...}';
        } else if (typeof v === 'string' && v.length > 30) text = JSON.stringify(v.slice(0, 27) + '...');
        else text = JSON.stringify(v);
        return `${k}=${text}`;
    });
    return '{' + parts.join(', ') + (keys.length > 4 ? ', ...' : '') + '}';
}

async function call(method, urlPath, opts = {}) {
    const headers = {};
    const actor = opts.label
        ? opts.label
        : !opts.user
            ? '(không header)'
            : opts.role === 'SYSTEM_ADMIN'
                ? `admin ${opts.user}`
                : opts.role && opts.role !== 'FAMILY_MEMBER' ? `user ${opts.user} (${opts.role})` : `user ${opts.user}`;
    if (opts.user) {
        headers['X-User-Id'] = String(opts.user);
        headers['X-User-Role'] = opts.role || 'FAMILY_MEMBER';
    }
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + urlPath, {
        method, headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    const payload = json && typeof json === 'object' && 'data' in json ? json.data : json;
    const note = opts.expect ? `   (kỳ vọng ${opts.expect})` : '';
    line(`${actor.padEnd(18)} ${method.padEnd(6)} ${urlPath.padEnd(38)} -> ${res.status}  ${short(payload)}${note}`);
    return { status: res.status, data: payload, json };
}

/* ---------- Kịch bản từng thẻ ---------- */
const SCENARIOS = {
    async 45() {
        line('CRUD bài viết, bình luận, cảm xúc');
        line('');
        const post = await call('POST', '/api/posts', { user: 5, body: { family_id: '1', post_type: 'NEWS', title: 'Họp mặt cuối năm', content: 'Mời cả nhà 20h thứ bảy.' }, expect: 201 });
        const id = post.data.post_id;
        await call('GET', `/api/posts/${id}`, { user: 5, expect: 200 });
        await call('PATCH', `/api/posts/${id}`, { user: 5, body: { content: 'Mời cả nhà 19h thứ bảy.' }, expect: 200 });
        await call('POST', '/api/comments', { user: 6, body: { post_id: id, content: 'Em tham gia ạ.' }, expect: 201 });
        await call('GET', `/api/comments?post_id=${id}`, { user: 5, expect: 200 });
        const r1 = await call('POST', '/api/reactions', { user: 5, body: { post_id: id, reaction_type: 'LOVE' }, expect: 201 });
        await call('POST', '/api/reactions', { user: 5, body: { post_id: id, reaction_type: 'LIKE' }, expect: 200 });
        line(`       -> lần 2 giữ nguyên reaction_id=${r1.data.reaction_id}, chỉ đổi loại`);
        await call('GET', `/api/reactions?post_id=${id}`, { user: 5, expect: '1 bản ghi' });
        await call('POST', '/api/posts', { user: 5, body: { family_id: '1', post_type: 'SPAM', content: 'x' }, expect: 400 });
        await call('DELETE', `/api/posts/${id}`, { user: 5, expect: 200 });
        await call('GET', `/api/posts/${id}`, { user: 5, expect: 404 });
    },

    async 46() {
        line('Phân quyền theo dòng họ');
        line('');
        await call('GET', '/api/posts?family_id=1', { expect: 401 });
        await call('GET', '/api/posts?family_id=1', { user: 5, role: 'GUEST', expect: 403 });
        await call('GET', '/api/posts?family_id=1', { user: 8, label: 'user 8 (chờ duyệt)', expect: 403 });
        await call('GET', '/api/posts?family_id=2', { user: 5, expect: 403 });
        await call('GET', '/api/posts?family_id=2', { user: 999, role: 'SYSTEM_ADMIN', expect: 200 });

        const post = await call('POST', '/api/posts', { user: 5, body: { family_id: '1', content: 'Bài của thành viên 5' }, expect: 201 });
        const id = post.data.post_id;
        await call('PATCH', `/api/posts/${id}`, { user: 6, body: { content: 'sửa trộm' }, expect: 403 });
        await call('DELETE', `/api/posts/${id}`, { user: 6, expect: 403 });
        await call('POST', '/api/comments', { user: 7, body: { post_id: id, content: 'bình luận trộm' }, expect: 403 });
        const cm = await call('POST', '/api/comments', { user: 6, body: { post_id: id, content: 'bình luận hợp lệ' }, expect: 201 });
        await call('DELETE', `/api/comments/${cm.data.comment_id}`, { user: 5, expect: 403 });
        const rx = await call('POST', '/api/reactions', { user: 5, body: { post_id: id, reaction_type: 'LIKE' }, expect: 201 });
        await call('DELETE', `/api/reactions/${rx.data.reaction_id}`, { user: 6, expect: 403 });
    },

    async 47() {
        line('GET /internal/stats và /internal/activity');
        line('');
        const post = await call('POST', '/api/posts', { user: 5, body: { family_id: '1', post_type: 'NEWS', content: 'Bài mẫu cho thống kê' }, expect: 201 });
        await call('POST', '/api/comments', { user: 6, body: { post_id: post.data.post_id, content: 'Bình luận mẫu' }, expect: 201 });
        await call('POST', '/api/reactions', { user: 5, body: { post_id: post.data.post_id, reaction_type: 'LOVE' }, expect: 201 });
        line('');
        await call('GET', '/internal/stats?family_id=1', { expect: 200 });
        await call('GET', '/internal/stats', { expect: 200 });
        await call('GET', '/internal/stats?family_id=2', { expect: 'posts_count=0' });
        await call('GET', '/internal/activity?family_id=1&limit=5', { expect: 200 });
        await call('GET', '/internal/activity', { expect: 400 });
        await call('GET', '/internal/activity?family_id=1&limit=99', { expect: 400 });
    },

    async 48() {
        line('Nhật ký sau mỗi thao tác ghi');
        line('');
        const post = await call('POST', '/api/posts', { user: 5, body: { family_id: '1', content: 'Bài demo nhật ký' }, expect: 201 });
        const id = post.data.post_id;
        await call('PATCH', `/api/posts/${id}`, { user: 5, body: { content: 'Đã sửa' }, expect: 200 });
        const cm = await call('POST', '/api/comments', { user: 6, body: { post_id: id, content: 'Bình luận' }, expect: 201 });
        await call('PATCH', `/api/comments/${cm.data.comment_id}`, { user: 6, body: { content: 'Bình luận đã sửa' }, expect: 200 });
        const rx = await call('POST', '/api/reactions', { user: 5, body: { post_id: id, reaction_type: 'LOVE' }, expect: 201 });
        await call('POST', '/api/reactions', { user: 5, body: { post_id: id, reaction_type: 'LIKE' }, expect: 200 });
        await call('DELETE', `/api/reactions/${rx.data.reaction_id}`, { user: 5, expect: 200 });
        await call('DELETE', `/api/comments/${cm.data.comment_id}`, { user: 6, expect: 200 });
        await call('DELETE', `/api/posts/${id}`, { user: 5, expect: 200 });
        await call('PATCH', '/api/posts/999999', { user: 5, body: { content: 'x' }, expect: 404 });
        await call('POST', '/api/posts', { user: 5, body: { family_id: '1', content: '   ' }, expect: 400 });

        for (let i = 0; i < 60 && auditEvents.length < 9; i++) await new Promise((r) => setTimeout(r, 100));
        line('');
        line(`Sự kiện report-service nhận được: ${auditEvents.length} (thao tác bị từ chối không sinh sự kiện)`);
        line('');
        line(' # | action | entity_type | entity_id | family_id | user_id');
        line('---+--------+-------------+-----------+-----------+--------');
        auditEvents.forEach((e, i) => {
            line(` ${String(i + 1).padStart(2)} | ${String(e.action).padEnd(6)} | ${String(e.entity_type).padEnd(11)} | ${String(e.entity_id).padEnd(9)} | ${String(e.family_id).padEnd(9)} | ${e.user_id}`);
        });
        const fields = new Set(auditEvents.map((e) => Object.keys(e).sort().join(',')));
        line('');
        line(`Đủ 5 trường: ${fields.size === 1 && [...fields][0] === 'action,entity_id,entity_type,family_id,user_id' ? 'ĐẠT' : 'HỎNG'}`);
        line(`Không chứa nội dung bài viết: ${JSON.stringify(auditEvents).includes('Bài demo nhật ký') ? 'HỎNG' : 'ĐẠT'}`);
    },
};

if (!SCENARIOS[TICKET]) {
    line('Cach dung: node demo/demo-api.mjs 45 | 46 | 47 | 48');
    process.exit(1);
}

main().catch(async (err) => {
    line('');
    line('[LOI] ' + err.message);
    await shutdown(1);
});

// Chạy giao diện web FamilyConnect ở CHẾ ĐỘ DỮ LIỆU MẪU (không cần backend).
//
//   node demo/web-demo.mjs
//   node demo/web-demo.mjs 8080      (đổi cổng)
//
// Script copy thư mục familyconnect/web sang thư mục tạm, bật USE_MOCKS = true
// rồi phục vụ tĩnh ở http://127.0.0.1:4173/index.html
//
// Không sửa file nào trong repo: bản gốc vẫn để USE_MOCKS = false để chạy với
// gateway thật khi có Docker.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', 'familyconnect', 'web');
const DEST = path.join(os.tmpdir(), 'fc-web-demo');
const PORT = Number(process.argv[2] || process.env.WEB_PORT || 4173);

if (!fs.existsSync(path.join(SRC, 'index.html'))) {
    console.error('[LOI] Khong thay thu muc web tai ' + SRC);
    process.exit(1);
}

// 1. Copy sạch sang thư mục tạm
fs.rmSync(DEST, { recursive: true, force: true });
fs.cpSync(SRC, DEST, { recursive: true });

// 2. Bật chế độ dữ liệu mẫu
const cfgFile = path.join(DEST, 'src', 'constants', 'AppConfig.js');
fs.writeFileSync(cfgFile, fs.readFileSync(cfgFile, 'utf8').replace('USE_MOCKS: false', 'USE_MOCKS: true'));

// 3. Bổ sung dữ liệu mẫu còn thiếu để trang không báo lỗi
const emptyList = JSON.stringify({ success: true, status_code: 200, message: 'OK', data: [] }, null, 2);
for (const name of ['comments.json', 'reactions.json', 'users.json']) {
    const file = path.join(DEST, 'mocks', name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, emptyList + '\n');
}

// 4. Phục vụ tĩnh
const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = path.join(DEST, decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(DEST)) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(file, (err, buf) => {
        if (err) {
            res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
            return res.end('404 ' + url.pathname);
        }
        res.writeHead(200, { 'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream' });
        res.end(buf);
    });
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error(`[LOI] Cong ${PORT} dang bi chiem. Thu: node demo/web-demo.mjs 4174`);
    else console.error('[LOI] ' + err.message);
    process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}/index.html`;
    console.log('');
    console.log('  Giao dien FamilyConnect (du lieu mau):  ' + url);
    console.log('  Dang nhap: admin@familyconnect.local / 12345678');
    console.log('');
    console.log('  Nhan Ctrl+C de tat.');
    if (process.platform === 'win32' && !process.env.NO_OPEN) {
        spawnSync('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
    }
});

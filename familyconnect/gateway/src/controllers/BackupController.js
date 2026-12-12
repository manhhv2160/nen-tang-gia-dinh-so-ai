const { execFile } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const execFileAsync = promisify(execFile);
const DATABASES = Object.freeze([
    'auth_db',
    'genealogy_db',
    'community_db',
    'event_db',
    'heritage_db',
    'report_db',
]);
const UPLOAD_AREAS = Object.freeze([
    {
        name: 'event_uploads',
        directory: process.env.BACKUP_EVENT_UPLOADS_DIR || '/backup-data/event',
        fileName: /^[a-f0-9-]{36}\.(jpg|png|webp)$/,
    },
    {
        name: 'heritage_uploads',
        directory: process.env.BACKUP_HERITAGE_UPLOADS_DIR || '/backup-data/heritage',
        fileName: /^[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/,
    },
]);
const MAGIC = Buffer.from('FAMILYCONNECT_BACKUP_V1\n');
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const MAX_BACKUP_BYTES = 1024 * 1024 * 1024;

let operationInProgress = false;

class BackupError extends Error {
    constructor(statusCode, message, data = null) {
        super(message);
        this.statusCode = statusCode;
        this.data = data;
    }
}

function pgEnvironment() {
    return {
        ...process.env,
        PGHOST: process.env.BACKUP_PGHOST || 'db',
        PGPORT: process.env.BACKUP_PGPORT || '5432',
        PGUSER: process.env.BACKUP_PGUSER || 'postgres',
        PGCONNECT_TIMEOUT: '10',
        ...(process.env.BACKUP_PGPASSWORD ? { PGPASSWORD: process.env.BACKUP_PGPASSWORD } : {}),
    };
}

async function runTool(command, args, options = {}) {
    try {
        return await execFileAsync(command, args, {
            env: pgEnvironment(),
            maxBuffer: 1024 * 1024,
            ...options,
        });
    } catch (error) {
        console.error(`[backup] ${command} failed:`, error.stderr || error.message);
        throw error;
    }
}

function sendError(res, error) {
    const statusCode = error instanceof BackupError ? error.statusCode : 500;
    const message = error instanceof BackupError
        ? error.message
        : 'Không thể hoàn tất thao tác sao lưu/khôi phục.';
    const data = error instanceof BackupError ? error.data : null;
    if (statusCode === 500) console.error('[backup] Operation failed:', error.message);
    if (!res.headersSent) {
        res.status(statusCode).json({
            success: false,
            status_code: statusCode,
            message,
            data,
        });
    } else {
        res.destroy(error);
    }
}

function startOperation(res) {
    if (operationInProgress) {
        res.status(409).json({
            success: false,
            status_code: 409,
            message: 'Một thao tác sao lưu hoặc khôi phục khác đang chạy.',
            data: null,
        });
        return false;
    }
    operationInProgress = true;
    return true;
}

async function removeTemporaryDirectory(directory) {
    if (!directory) return;
    try {
        await fs.promises.rm(directory, { recursive: true, force: true });
    } catch (error) {
        console.error('[backup] Could not remove temporary files:', error.message);
    }
}

async function sha256File(filePath) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
    return hash.digest('hex');
}

async function collectUploadFiles() {
    const files = [];
    for (const area of UPLOAD_AREAS) {
        let entries;
        try {
            entries = await fs.promises.readdir(area.directory, { withFileTypes: true });
        } catch (error) {
            console.error(`[backup] Could not read ${area.name}:`, error.message);
            throw new BackupError(500, `Không truy cập được thư mục ${area.name}.`);
        }
        for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
            if (entry.name === 'lost+found' && entry.isDirectory()) continue;
            if (entry.name === '.gitkeep' && entry.isFile()) continue;
            if (!entry.isFile() || !area.fileName.test(entry.name)) {
                throw new BackupError(500, `Thư mục ${area.name} có mục không hợp lệ: ${entry.name}.`);
            }
            const filePath = path.join(area.directory, entry.name);
            const stat = await fs.promises.stat(filePath);
            files.push({
                area: area.name,
                name: entry.name,
                size: stat.size,
                sha256: await sha256File(filePath),
                filePath,
            });
        }
    }
    return files;
}

async function makeBackup(directory) {
    const entries = [];
    for (const database of DATABASES) {
        const fileName = `${database}.dump`;
        const filePath = path.join(directory, fileName);
        await runTool('pg_dump', ['--format=custom', '--file', filePath, database]);
        const stat = await fs.promises.stat(filePath);
        entries.push({
            name: database,
            size: stat.size,
            sha256: await sha256File(filePath),
            fileName,
            filePath,
        });
    }
    const files = await collectUploadFiles();

    const manifest = Buffer.from(JSON.stringify({
        format: 'familyconnect-postgresql-backup',
        version: 1,
        created_at: new Date().toISOString(),
        databases: entries.map(({ name, size, sha256 }) => ({ name, size, sha256 })),
        files: files.map(({ area, name, size, sha256 }) => ({ area, name, size, sha256 })),
    }));
    if (manifest.length > MAX_MANIFEST_BYTES) {
        throw new BackupError(500, 'Thông tin bản sao lưu vượt quá giới hạn.');
    }

    const header = Buffer.alloc(MAGIC.length + 4);
    MAGIC.copy(header);
    header.writeUInt32BE(manifest.length, MAGIC.length);
    const totalSize = header.length + manifest.length
        + entries.reduce((sum, entry) => sum + entry.size, 0)
        + files.reduce((sum, file) => sum + file.size, 0);
    if (totalSize > MAX_BACKUP_BYTES) {
        throw new BackupError(413, 'Bản sao lưu vượt quá giới hạn 1 GB.');
    }
    const backupPath = path.join(directory, 'familyconnect.fcbak');
    const backupStream = async function* () {
        yield header;
        yield manifest;
        for (const entry of entries) {
            for await (const chunk of fs.createReadStream(entry.filePath)) yield chunk;
        }
        for (const file of files) {
            for await (const chunk of fs.createReadStream(file.filePath)) yield chunk;
        }
    };
    await pipeline(Readable.from(backupStream()), fs.createWriteStream(backupPath, { flags: 'wx' }));

    return { backupPath, size: totalSize };
}

async function downloadBackup(req, res) {
    if (!startOperation(res)) return;
    let directory;
    try {
        directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'familyconnect-backup-'));
        const { backupPath, size } = await makeBackup(directory);
        const date = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        res.status(200);
        res.set({
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(size),
            'Content-Disposition': `attachment; filename="familyconnect-backup-${date}.fcbak"`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
        });
        await pipeline(fs.createReadStream(backupPath), res);
    } catch (error) {
        sendError(res, error);
    } finally {
        await removeTemporaryDirectory(directory);
        operationInProgress = false;
    }
}

async function receiveBackup(req, destination) {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_BACKUP_BYTES) {
        throw new BackupError(413, 'Tệp sao lưu vượt quá giới hạn 1 GB.');
    }
    const contentType = req.headers['content-type'] || '';
    if (contentType && !contentType.toLowerCase().startsWith('application/octet-stream')) {
        throw new BackupError(415, 'Tệp khôi phục phải có Content-Type application/octet-stream.');
    }

    let size = 0;
    const limiter = new Transform({
        transform(chunk, encoding, callback) {
            size += chunk.length;
            if (size > MAX_BACKUP_BYTES) {
                const error = new BackupError(413, 'Tệp sao lưu vượt quá giới hạn 1 GB.');
                callback(error);
                return;
            }
            callback(null, chunk);
        },
    });
    try {
        await pipeline(req, limiter, fs.createWriteStream(destination, { flags: 'wx' }));
    } catch (error) {
        if (error instanceof BackupError) throw error;
        throw new BackupError(400, 'Không thể nhận tệp sao lưu.');
    }
    if (size === 0) throw new BackupError(400, 'Tệp sao lưu rỗng.');
    return size;
}

async function readAt(filePath, offset, length) {
    const file = await fs.promises.open(filePath, 'r');
    try {
        const buffer = Buffer.alloc(length);
        let totalRead = 0;
        while (totalRead < length) {
            const { bytesRead } = await file.read(
                buffer,
                totalRead,
                length - totalRead,
                offset + totalRead,
            );
            if (bytesRead === 0) throw new BackupError(400, 'Tệp sao lưu bị cắt ngắn.');
            totalRead += bytesRead;
        }
        return buffer;
    } finally {
        await file.close();
    }
}

async function parseManifest(backupPath, fileSize) {
    const prefixLength = MAGIC.length + 4;
    if (fileSize < prefixLength) throw new BackupError(400, 'Định dạng tệp sao lưu không hợp lệ.');
    const prefix = await readAt(backupPath, 0, prefixLength);
    if (!prefix.subarray(0, MAGIC.length).equals(MAGIC)) {
        throw new BackupError(400, 'Định dạng tệp sao lưu không hợp lệ.');
    }

    const manifestLength = prefix.readUInt32BE(MAGIC.length);
    if (manifestLength < 2 || manifestLength > MAX_MANIFEST_BYTES) {
        throw new BackupError(400, 'Thông tin tệp sao lưu không hợp lệ.');
    }
    const manifestBytes = await readAt(backupPath, prefixLength, manifestLength);
    let manifest;
    try {
        manifest = JSON.parse(manifestBytes.toString('utf8'));
    } catch {
        throw new BackupError(400, 'Thông tin tệp sao lưu không đọc được.');
    }

    if (!manifest
        || typeof manifest !== 'object'
        || manifest.format !== 'familyconnect-postgresql-backup'
        || manifest.version !== 1
        || !Array.isArray(manifest.databases)
        || manifest.databases.length !== DATABASES.length
        || !Array.isArray(manifest.files)) {
        throw new BackupError(400, 'Phiên bản hoặc nội dung bản sao lưu không được hỗ trợ.');
    }

    let totalSize = prefixLength + manifestLength;
    for (let index = 0; index < DATABASES.length; index += 1) {
        const entry = manifest.databases[index];
        if (entry?.name !== DATABASES[index]
            || !Number.isSafeInteger(entry.size)
            || entry.size < 1
            || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
            throw new BackupError(400, 'Danh sách database trong bản sao lưu không hợp lệ.');
        }
        totalSize += entry.size;
    }
    const fileNames = new Set();
    for (const entry of manifest.files) {
        const area = UPLOAD_AREAS.find((candidate) => candidate.name === entry?.area);
        const key = `${entry?.area}/${entry?.name}`;
        if (!area
            || typeof entry.name !== 'string'
            || !area.fileName.test(entry.name)
            || fileNames.has(key)
            || !Number.isSafeInteger(entry.size)
            || entry.size < 1
            || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
            throw new BackupError(400, 'Danh sách tệp tải lên trong bản sao lưu không hợp lệ.');
        }
        fileNames.add(key);
        totalSize += entry.size;
    }
    if (totalSize !== fileSize) throw new BackupError(400, 'Kích thước tệp không khớp với thông tin sao lưu.');
    return { manifest, dataOffset: prefixLength + manifestLength };
}

async function extractDatabaseDumps(backupPath, directory, fileSize) {
    const { manifest, dataOffset } = await parseManifest(backupPath, fileSize);
    const dumps = [];
    let offset = dataOffset;
    for (const entry of manifest.databases) {
        const filePath = path.join(directory, `${entry.name}.dump`);
        await pipeline(
            fs.createReadStream(backupPath, { start: offset, end: offset + entry.size - 1 }),
            fs.createWriteStream(filePath, { flags: 'wx' }),
        );
        if (await sha256File(filePath) !== entry.sha256) {
            throw new BackupError(400, `Tệp dữ liệu ${entry.name} không khớp checksum.`);
        }
        try {
            await runTool('pg_restore', ['--file=/dev/null', filePath]);
        } catch {
            throw new BackupError(400, `Tệp dữ liệu ${entry.name} không phải bản sao PostgreSQL hợp lệ.`);
        }
        dumps.push({ database: entry.name, filePath });
        offset += entry.size;
    }
    return dumps;
}

async function extractUploadFiles(backupPath, directory, fileSize) {
    const { manifest, dataOffset } = await parseManifest(backupPath, fileSize);
    let offset = dataOffset + manifest.databases.reduce((sum, entry) => sum + entry.size, 0);
    const files = [];
    for (const entry of manifest.files) {
        const areaDirectory = path.join(directory, entry.area);
        await fs.promises.mkdir(areaDirectory, { recursive: true });
        const filePath = path.join(areaDirectory, entry.name);
        await pipeline(
            fs.createReadStream(backupPath, { start: offset, end: offset + entry.size - 1 }),
            fs.createWriteStream(filePath, { flags: 'wx' }),
        );
        if (await sha256File(filePath) !== entry.sha256) {
            throw new BackupError(400, `Tệp tải lên ${entry.name} không khớp checksum.`);
        }
        files.push({ ...entry, filePath });
        offset += entry.size;
    }
    return files;
}

async function validateUploadDirectories() {
    for (const area of UPLOAD_AREAS) {
        let entries;
        try {
            entries = await fs.promises.readdir(area.directory, { withFileTypes: true });
        } catch (error) {
            console.error(`[backup] Could not read ${area.name}:`, error.message);
            throw new BackupError(500, `Không truy cập được thư mục ${area.name}.`);
        }
        for (const entry of entries) {
            if (entry.name === 'lost+found' && entry.isDirectory()) continue;
            if (entry.name === '.gitkeep' && entry.isFile()) continue;
            if (!entry.isFile() || !area.fileName.test(entry.name)) {
                throw new BackupError(500, `Thư mục ${area.name} có mục không hợp lệ: ${entry.name}.`);
            }
        }
    }
}

async function replaceUploadFiles(files, onAreaRestored) {
    for (const area of UPLOAD_AREAS) {
        const currentEntries = await fs.promises.readdir(area.directory, { withFileTypes: true });
        for (const entry of currentEntries) {
            if (entry.name !== 'lost+found' && entry.name !== '.gitkeep') {
                await fs.promises.unlink(path.join(area.directory, entry.name));
            }
        }
        for (const file of files.filter((entry) => entry.area === area.name)) {
            await fs.promises.copyFile(
                file.filePath,
                path.join(area.directory, file.name),
                fs.constants.COPYFILE_EXCL,
            );
        }
        onAreaRestored(area.name);
    }
}

async function verifyDatabasesExist() {
    const sql = `SELECT datname FROM pg_database WHERE datname IN (${DATABASES.map((name) => `'${name}'`).join(', ')}) ORDER BY datname`;
    const { stdout } = await runTool('psql', [
        '--no-psqlrc',
        '--tuples-only',
        '--no-align',
        '--dbname=postgres',
        `--command=${sql}`,
    ]);
    const existing = stdout.trim().split(/\r?\n/).filter(Boolean);
    if (DATABASES.some((name) => !existing.includes(name))) {
        throw new BackupError(500, 'Một hoặc nhiều database của FamilyConnect chưa được khởi tạo.');
    }
}

async function restoreBackup(req, res) {
    if (!startOperation(res)) return;
    let directory;
    let restored = [];
    let currentDatabase = null;
    try {
        directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'familyconnect-restore-'));
        const backupPath = path.join(directory, 'upload.fcbak');
        const fileSize = await receiveBackup(req, backupPath);
        const dumps = await extractDatabaseDumps(backupPath, directory, fileSize);
        const files = await extractUploadFiles(backupPath, directory, fileSize);
        await verifyDatabasesExist();
        await validateUploadDirectories();

        const restoredFileAreas = [];
        let failedFileArea = null;
        try {
            await replaceUploadFiles(files, (area) => restoredFileAreas.push(area));
        } catch (error) {
            console.error('[backup] Upload restore failed:', error.message);
            failedFileArea = UPLOAD_AREAS[restoredFileAreas.length]?.name ?? null;
            throw new BackupError(
                500,
                'Khôi phục tệp tải lên chưa hoàn tất; các thư mục có thể đã được thay đổi.',
                {
                    restored_databases: [],
                    restored_file_areas: restoredFileAreas,
                    failed_file_area: failedFileArea,
                },
            );
        }

        for (const dump of dumps) {
            currentDatabase = dump.database;
            try {
                await runTool('pg_restore', [
                    '--clean',
                    '--if-exists',
                    '--exit-on-error',
                    `--dbname=${dump.database}`,
                    dump.filePath,
                ]);
            } catch (error) {
                throw new BackupError(
                    500,
                    `Khôi phục thất bại tại ${currentDatabase}. Một phần dữ liệu có thể đã được thay đổi.`,
                    {
                        restored_databases: restored,
                        restored_file_areas: restoredFileAreas,
                        failed_database: currentDatabase,
                    },
                );
            }
            restored.push(currentDatabase);
        }

        res.status(200).json({
            success: true,
            status_code: 200,
            message: 'Đã khôi phục toàn bộ dữ liệu FamilyConnect.',
            data: {
                restored_databases: restored,
                restored_file_areas: restoredFileAreas,
            },
        });
    } catch (error) {
        sendError(res, error);
    } finally {
        await removeTemporaryDirectory(directory);
        operationInProgress = false;
    }
}

function requireSystemAdmin(req, res, next) {
    if (req.headers['x-user-role'] !== 'SYSTEM_ADMIN') {
        return res.status(403).json({
            success: false,
            status_code: 403,
            message: 'Chỉ quản trị hệ thống mới được sao lưu hoặc khôi phục dữ liệu.',
            data: null,
        });
    }
    return next();
}

module.exports = { downloadBackup, restoreBackup, requireSystemAdmin };


import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invalid, missing } from '../utils.js';

const directory = path.resolve(
    process.env.UPLOAD_DIR ||
    fileURLToPath(new URL('../../uploads/', import.meta.url))
);

const extensions = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
};

const validName = /^[a-f0-9-]{36}\.(jpg|png|webp)$/;

// Tiếp nhận ảnh, giới hạn 10 MB
export const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1
    }
}).single('file');

// Kiểm tra và lưu hình ảnh
export async function saveFile(file) {
    if (!file || !extensions[file.mimetype]) {
        invalid('file', 'JPG, PNG or WEBP required');
    }

    const b = file.buffer;
    const mime = file.mimetype;

    const valid =
        mime === 'image/jpeg'
            ? b[0] === 255 && b[1] === 216 && b[2] === 255
            : mime === 'image/png'
                ? b.subarray(0, 8).equals(
                    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
                )
                : b.toString('ascii', 0, 4) === 'RIFF' &&
                  b.toString('ascii', 8, 12) === 'WEBP';

    if (!valid) {
        invalid('file', 'Invalid image contents');
    }

    const name = randomUUID() + '.' + extensions[mime];

    await mkdir(directory, { recursive: true });

    await writeFile(
        path.join(directory, name),
        b,
        { flag: 'wx' }
    );

    return {
        file_name: name,
        size: file.size,
        content_type: mime
    };
}

// Lấy đường dẫn vật lý của ảnh
export async function filePath(name) {
    if (!validName.test(name)) missing();

    const full = path.join(directory, name);

    try {
        await access(full);
    } catch {
        missing();
    }

    return full;
}

// Xóa ảnh khỏi bộ nhớ
export async function removeFile(name) {
    if (!name || !validName.test(name)) return;

    try {
        await unlink(path.join(directory, name));
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.error(error);
        }
    }
}

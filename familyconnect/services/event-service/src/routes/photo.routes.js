
import { Router } from 'express';
import { db } from '../config/database.js';
import { access } from '../clients/GenealogyClient.js';
import { id, str, missing, send } from '../utils.js';
import {
    upload,
    saveFile,
    filePath,
    removeFile
} from '../services/FileStorageService.js';

const router = Router();

// Lấy thông tin sự kiện
async function getEvent(eventId) {
    const { rows } = await db.query(
        'SELECT * FROM event WHERE event_id = $1',
        [eventId]
    );

    if (!rows.length) missing();

    return rows[0];
}

// Kiểm tra quyền truy cập sự kiện
async function checkAccess(req, res, next) {
    const eventId = id(req.params.id);
    const event = await getEvent(eventId);

    await access(req.user, event.family_id);

    req.event = event;
    next();
}

// GET: Danh sách ảnh
router.get('/:id/photos', checkAccess, async (req, res) => {
    const { rows } = await db.query(
        `SELECT * FROM event_photo
         WHERE event_id = $1
         ORDER BY created_at DESC, photo_id DESC`,
        [req.event.event_id]
    );

    send(res, rows);
});

// POST: Upload ảnh
router.post(
    '/:id/photos',
    checkAccess,
    upload,
    async (req, res) => {
        const caption = str(
            req.body.caption,
            'caption',
            1000
        );

        const file = await saveFile(req.file);

        const url =
            `/api/v1/events/${req.event.event_id}` +
            `/photos/files/${file.file_name}`;

        let result;

        try {
            result = await db.query(
                `INSERT INTO event_photo
                 (event_id, user_id, file_url, caption)
                 VALUES ($1, $2, $3, $4)
                 RETURNING *`,
                [
                    req.event.event_id,
                    req.user.userId,
                    url,
                    caption
                ]
            );
        } catch (error) {
            await removeFile(file.file_name);
            throw error;
        }

        send(res, result.rows[0], 201);
    }
);

// GET: Xem tệp ảnh
router.get(
    '/:id/photos/files/:name',
    checkAccess,
    async (req, res) => {
        const url =
            `/api/v1/events/${req.event.event_id}` +
            `/photos/files/${req.params.name}`;

        const { rows } = await db.query(
            `SELECT photo_id FROM event_photo
             WHERE event_id = $1 AND file_url = $2`,
            [req.event.event_id, url]
        );

        if (!rows.length) missing();

        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Cache-Control', 'private, no-store');

        res.sendFile(await filePath(req.params.name));
    }
);

// DELETE: Xóa ảnh
router.delete(
    '/:id/photos/:photoId',
    checkAccess,
    async (req, res) => {
        const photoId = id(req.params.photoId, 'photo_id');

        const { rows } = await db.query(
            `SELECT * FROM event_photo
             WHERE photo_id = $1 AND event_id = $2`,
            [photoId, req.event.event_id]
        );

        if (!rows.length) missing();

        const photo = rows[0];

        // Người đăng hoặc admin mới được xóa
        await access(
            req.user,
            req.event.family_id,
            photo.user_id,
            true
        );

        await db.query(
            `DELETE FROM event_photo
             WHERE photo_id = $1 AND event_id = $2`,
            [photoId, req.event.event_id]
        );

        const name = photo.file_url.split('/').pop();

        await removeFile(name);

        send(res, null);
    }
);

export default router;

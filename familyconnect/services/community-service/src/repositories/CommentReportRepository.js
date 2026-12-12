import pool from '../config/database.js';

// Báo cáo không có family_id riêng: lấy qua comment -> post để lọc theo dòng họ.
const SELECT_REPORT = `
    SELECT cr.*, c.content AS comment_content, c.user_id AS comment_author_id,
           p.family_id, p.post_id
    FROM comment_report cr
    JOIN comment c ON c.comment_id = cr.comment_id
    JOIN post p ON p.post_id = c.post_id`;

export async function findMine(commentId, userId) {
    const result = await pool.query(
        'SELECT report_id FROM comment_report WHERE comment_id = $1 AND user_id = $2',
        [commentId, userId],
    );
    return result.rows[0] ?? null;
}

export async function create({ comment_id, user_id, reason, details }) {
    const result = await pool.query(
        `INSERT INTO comment_report (comment_id, user_id, reason, details)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [comment_id, user_id, reason, details],
    );
    return result.rows[0];
}

export async function listByFamily(familyId, { status = null, limit, offset }) {
    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM comment_report cr
         JOIN comment c ON c.comment_id = cr.comment_id
         JOIN post p ON p.post_id = c.post_id
         WHERE p.family_id = $1 AND ($2::text IS NULL OR cr.status = $2)`,
        [familyId, status],
    );
    const result = await pool.query(
        `${SELECT_REPORT}
         WHERE p.family_id = $1 AND ($2::text IS NULL OR cr.status = $2)
         ORDER BY cr.created_at DESC, cr.report_id DESC
         LIMIT $3 OFFSET $4`,
        [familyId, status, limit, offset],
    );
    return { rows: result.rows, total: countResult.rows[0].total };
}

export async function findById(reportId) {
    const result = await pool.query(`${SELECT_REPORT} WHERE cr.report_id = $1`, [reportId]);
    return result.rows[0] ?? null;
}

export async function resolve(reportId, { status, resolvedBy, note }) {
    const result = await pool.query(
        `UPDATE comment_report
         SET status = $1, resolved_by = $2, resolved_at = NOW(), resolution_note = $3, updated_at = NOW()
         WHERE report_id = $4 AND status = 'PENDING'
         RETURNING *`,
        [status, resolvedBy, note, reportId],
    );
    return result.rows[0] ?? null;
}

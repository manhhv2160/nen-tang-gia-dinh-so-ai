import pool from '../config/database.js';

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

import pool from '../config/database.js';

// is_edited: bình luận đã được sửa hay chưa (updated_at lớn hơn created_at).
const SELECT_COMMENT = `SELECT *, (updated_at > created_at) AS is_edited FROM comment`;

export async function listByPost(postId, { limit, offset, userId = null }) {
    const countResult = await pool.query('SELECT COUNT(*)::int AS total FROM comment WHERE post_id = $1', [postId]);
    const result = await pool.query(
        `SELECT c.*,
                (c.updated_at > c.created_at) AS is_edited,
                (cr.report_id IS NOT NULL) AS reported_by_me,
                COALESCE(rc.report_count, 0)::int AS report_count
         FROM comment c
         LEFT JOIN comment_report cr
                ON cr.comment_id = c.comment_id AND cr.user_id = $4
         LEFT JOIN (
             SELECT comment_id, COUNT(*)::int AS report_count
             FROM comment_report
             GROUP BY comment_id
         ) rc ON rc.comment_id = c.comment_id
         WHERE c.post_id = $1
         ORDER BY c.created_at ASC, c.comment_id ASC
         LIMIT $2 OFFSET $3`,
        [postId, limit, offset, userId],
    );
    return { rows: result.rows, total: countResult.rows[0].total };
}

export async function findById(commentId) {
    const result = await pool.query(`${SELECT_COMMENT} WHERE comment_id = $1`, [commentId]);
    return result.rows[0] ?? null;
}

export async function create({ post_id, user_id, content }) {
    const result = await pool.query(
        `INSERT INTO comment (post_id, user_id, content)
         VALUES ($1, $2, $3)
         RETURNING *, (updated_at > created_at) AS is_edited`,
        [post_id, user_id, content],
    );
    return result.rows[0];
}

export async function update(commentId, content) {
    const result = await pool.query(
        `UPDATE comment SET content = $1, updated_at = NOW()
         WHERE comment_id = $2
         RETURNING *, (updated_at > created_at) AS is_edited`,
        [content, commentId],
    );
    return result.rows[0] ?? null;
}

export async function remove(commentId) {
    const result = await pool.query('DELETE FROM comment WHERE comment_id = $1 RETURNING comment_id', [commentId]);
    return result.rowCount > 0;
}

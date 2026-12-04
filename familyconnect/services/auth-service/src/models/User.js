// Model User: user_id, email, password_hash, full_name, role, created_at, updated_at
const pool = require('../config/db');

class User {
    static async findByEmail(email) {
        const query = 'SELECT * FROM users WHERE email = $1';
        const { rows } = await pool.query(query, [email]);
        return rows[0]; // Trả về user đầu tiên tìm thấy hoặc undefined
    }

    static async create(userData) {
        const { username, email, password } = userData;
        const query = `
            INSERT INTO users (full_name, email, password_hash)
            VALUES ($1, $2, $3)
            RETURNING user_id, full_name, email, created_at;
        `;
        const values = [username, email, password];
        const { rows } = await pool.query(query, values);
        return rows[0]; // Trả về thông tin user vừa tạo
    }

    // Lấy user theo id (không trả password_hash)
    static async findById(userId) {
        const query = `
            SELECT user_id, email, full_name, role, created_at, updated_at
            FROM users WHERE user_id = $1;
        `;
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }

    // Lấy danh sách tất cả user (không trả password_hash)
    static async findAll({ q = null, role = null, limit = 50, offset = 0, sort = '-created_at' } = {}) {
        const sortFields = { created_at: 'created_at', full_name: 'full_name' };
        const descending = sort.startsWith('-');
        const sortField = descending ? sort.slice(1) : sort;
        const sortColumn = sortFields[sortField];
        if (!sortColumn) {
            throw new Error('Unsupported user sort field');
        }

        const filters = [role || null, q ? `%${q}%` : null];
        const where = `
            WHERE ($1::text IS NULL OR role = $1)
              AND ($2::text IS NULL OR email ILIKE $2 OR full_name ILIKE $2)
        `;
        const [usersResult, countResult] = await Promise.all([
            pool.query(
                `SELECT user_id, email, full_name, role, created_at, updated_at
                 FROM users ${where}
                 ORDER BY ${sortColumn} ${descending ? 'DESC' : 'ASC'}, user_id ASC
                 LIMIT $3 OFFSET $4`,
                [...filters, limit, offset]
            ),
            pool.query(`SELECT COUNT(*)::int AS total FROM users ${where}`, filters)
        ]);

        return { users: usersResult.rows, total: countResult.rows[0].total };
    }

    static async getStats() {
        const query = `
            SELECT COALESCE(SUM(user_count), 0)::int AS users_count,
                   COALESCE(jsonb_object_agg(role, user_count), '{}'::jsonb) AS users_by_role
            FROM (
                SELECT role, COUNT(*)::int AS user_count
                FROM users
                GROUP BY role
            ) role_counts;
        `;
        const { rows } = await pool.query(query);
        return rows[0];
    }

    // Cập nhật vai trò người dùng
    static async updateRole(userId, role) {
        const query = `
            UPDATE users 
            SET role = $1, updated_at = CURRENT_TIMESTAMP 
            WHERE user_id = $2 
            RETURNING user_id, email, full_name, role, updated_at;
        `;
        const { rows } = await pool.query(query, [role, userId]);
        return rows[0];
    }

    static async verify(userId, newRole, isVerified) {
        const query = `
            UPDATE users
            SET role = CASE WHEN role = 'GUEST' THEN $1 ELSE role END,
                is_verified = $2,
                updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $3
            RETURNING user_id, email, full_name, role, is_verified, updated_at;
        `;
        const { rows } = await pool.query(query, [newRole, isVerified, userId]);
        return rows[0];
    }

    // Xóa người dùng
    static async delete(userId) {
        const query = 'DELETE FROM users WHERE user_id = $1 RETURNING user_id;';
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }
}

module.exports = User;
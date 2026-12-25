// Model User: user_id, email, password_hash, full_name, role, created_at, updated_at
const pool = require('../config/db');

class User {
    static async findByEmail(email) {
        const query = 'SELECT * FROM users WHERE email = $1';
        const { rows } = await pool.query(query, [email]);
        return rows[0];
    }

    static async create(userData) {
        const { username, email, password } = userData;
        const query = `
            INSERT INTO users (full_name, email, password_hash)
            VALUES ($1, $2, $3)
            RETURNING user_id, full_name, email, role, created_at;
        `;
        const values = [username, email, password];
        const { rows } = await pool.query(query, values);
        return rows[0];
    }

    static async findById(userId) {
        const query = `
            SELECT user_id, email, full_name, role, created_at, updated_at
            FROM users WHERE user_id = $1;
        `;
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }

    static async findNamesByIds(userIds) {
        const query = `
            SELECT user_id, full_name
            FROM users
            WHERE user_id = ANY($1::BIGINT[])
            ORDER BY user_id;
        `;
        const { rows } = await pool.query(query, [userIds]);
        return rows;
    }

    static async findByIdWithPassword(userId) {
        const query = 'SELECT * FROM users WHERE user_id = $1;';
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }

    static async findAll({ q, role, limit, offset, sort }) {
        const conditions = [];
        const values = [];
        if (role) {
            values.push(role);
            conditions.push(`role = $${values.length}`);
        }
        if (q) {
            values.push(`%${q}%`);
            conditions.push(`(email ILIKE $${values.length} OR full_name ILIKE $${values.length})`);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const direction = sort.startsWith('-') ? 'DESC' : 'ASC';
        const column = sort.replace(/^-/, '');
        const totalResult = await pool.query(`SELECT COUNT(*)::int AS total FROM users ${where}`, values);
        const rowsResult = await pool.query(
            `SELECT user_id, email, full_name, role, created_at, updated_at
             FROM users
             ${where}
             ORDER BY ${column} ${direction}, user_id ASC
             LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );
        return { users: rowsResult.rows, total: totalResult.rows[0].total };
    }

    static async updateProfile(userId, fullName) {
        const query = `
            UPDATE users
            SET full_name = $1, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $2
            RETURNING user_id, email, full_name, role, created_at, updated_at;
        `;
        const { rows } = await pool.query(query, [fullName, userId]);
        return rows[0];
    }

    static async updatePassword(userId, passwordHash) {
        const query = `
            UPDATE users
            SET password_hash = $1, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $2
            RETURNING user_id;
        `;
        const { rows } = await pool.query(query, [passwordHash, userId]);
        return rows[0];
    }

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

    // Atomic promotion: never overwrite a concurrently assigned admin role.
    static async promoteToFamilyMember(userId) {
        const { rows } = await pool.query(`UPDATE users
            SET role = 'FAMILY_MEMBER', updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $1 AND role = 'GUEST'
            RETURNING user_id, email, full_name, role, created_at, updated_at`, [userId]);
        return rows[0] || await this.findById(userId);
    }

    static async verify(userId, newRole) {
        return await this.updateRole(userId, newRole);
    }

    static async delete(userId) {
        const query = 'DELETE FROM users WHERE user_id = $1 RETURNING user_id;';
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }

    static async countStats() {
        const query = `
            SELECT 
                COUNT(*)::int AS total_users,
                COUNT(*) FILTER (WHERE role != 'GUEST')::int AS active_users,
                COUNT(*) FILTER (WHERE role = 'GUEST')::int AS pending_guests
            FROM users;
        `;
        const { rows } = await pool.query(query);
        return rows[0];
    }
}

module.exports = User;
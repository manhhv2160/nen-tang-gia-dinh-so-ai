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

    static async findByIdWithPassword(userId) {
        const query = 'SELECT * FROM users WHERE user_id = $1;';
        const { rows } = await pool.query(query, [userId]);
        return rows[0];
    }

    static async findAll() {
        const query = `
            SELECT user_id, email, full_name, role, created_at, updated_at
            FROM users ORDER BY user_id ASC;
        `;
        const { rows } = await pool.query(query);
        return rows[0];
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
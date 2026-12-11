import pool from '../config/database.js';

export async function listByFamily(familyId, { filters, limit, offset, sortField, sortDirection }) {
    const conditions = ['family_id = $1'];
    const values = [familyId];
    const addCondition = (sql, value) => {
        values.push(value);
        conditions.push(sql.replace('?', `$${values.length}`));
    };

    if (filters.branch_id !== undefined) addCondition('branch_id = ?', filters.branch_id);
    if (filters.generation !== undefined) addCondition('generation = ?', filters.generation);
    if (filters.gender !== undefined) addCondition('gender = ?', filters.gender);
    if (filters.is_verified !== undefined) addCondition('is_verified = ?', filters.is_verified);
    if (filters.occupation !== undefined) addCondition('occupation ILIKE ?', `%${filters.occupation}%`);
    if (filters.address !== undefined) addCondition('address ILIKE ?', `%${filters.address}%`);
    if (filters.q !== undefined) {
        values.push(`%${filters.q}%`);
        conditions.push(`(full_name ILIKE $${values.length} OR occupation ILIKE $${values.length} OR address ILIKE $${values.length})`);
    }

    const where = conditions.join(' AND ');
    const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM member WHERE ${where}`, values);
    const sortColumns = {
        full_name: 'full_name',
        generation: 'generation',
        date_of_birth: 'date_of_birth',
    };
    const result = await pool.query(
        `SELECT * FROM member WHERE ${where}
         ORDER BY ${sortColumns[sortField]} ${sortDirection} NULLS LAST, member_id ASC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
    );
    return { rows: result.rows, total: countResult.rows[0].total };
}

export async function findById(memberId) {
    const result = await pool.query('SELECT * FROM member WHERE member_id = $1', [memberId]);
    return result.rows[0] ?? null;
}

export async function search(query, familyIds) {
    const result = await pool.query(
        `SELECT member_id, family_id, branch_id, full_name, gender, date_of_birth,
                date_of_death, generation, occupation, education, address, bio, is_verified
         FROM member
         WHERE family_id = ANY($1::bigint[])
           AND (full_name ILIKE $2 OR occupation ILIKE $2 OR address ILIKE $2
                OR education ILIKE $2 OR bio ILIKE $2)
         ORDER BY generation NULLS LAST, full_name, member_id
         LIMIT 50`,
        [familyIds, `%${query}%`],
    );
    return result.rows;
}

export async function listForFamily(familyId, limit = 100) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 200);
    const result = await pool.query(
        `SELECT member_id, family_id, branch_id, full_name, gender, date_of_birth,
                date_of_death, generation, occupation, education, address, bio, is_verified
         FROM member
         WHERE family_id = $1
         ORDER BY generation NULLS LAST, full_name, member_id
         LIMIT $2`,
        [familyId, safeLimit],
    );
    return result.rows;
}

export async function listMembershipsByUserId(userId) {
    const result = await pool.query(
        `SELECT family_id, member_id, is_verified
         FROM member
         WHERE user_id = $1
         ORDER BY family_id, member_id`,
        [userId],
    );
    return result.rows;
}

export async function create(member) {
    const fields = [
        'family_id', 'branch_id', 'full_name', 'gender', 'date_of_birth', 'date_of_death',
        'generation', 'occupation', 'education', 'address', 'bio',
    ];
    const result = await pool.query(
        `INSERT INTO member (${fields.join(', ')})
         VALUES (${fields.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`,
        fields.map((field) => member[field] ?? null),
    );
    return result.rows[0];
}

export async function update(memberId, changes) {
    const allowed = [
        'branch_id', 'full_name', 'gender', 'date_of_birth', 'date_of_death',
        'generation', 'occupation', 'education', 'address', 'bio',
    ];
    const entries = Object.entries(changes).filter(([key]) => allowed.includes(key));
    if (!entries.length) return findById(memberId);
    const values = entries.map(([, value]) => value);
    const assignments = entries.map(([key], index) => `${key} = $${index + 1}`);
    values.push(memberId);
    const result = await pool.query(
        `UPDATE member SET ${assignments.join(', ')}, updated_at = NOW()
         WHERE member_id = $${values.length} RETURNING *`,
        values,
    );
    return result.rows[0] ?? null;
}

export async function linkUser(memberId, userId) {
    const result = await pool.query(
        `UPDATE member SET user_id = $1, updated_at = NOW()
         WHERE member_id = $2 AND user_id IS NULL
         RETURNING *`,
        [userId, memberId],
    );
    return result.rows[0] ?? null;
}

export async function verify(memberId) {
    const result = await pool.query(
        `UPDATE member SET is_verified = TRUE, updated_at = NOW()
         WHERE member_id = $1
         RETURNING *`,
        [memberId],
    );
    return result.rows[0] ?? null;
}

export async function remove(memberId) {
    const result = await pool.query('DELETE FROM member WHERE member_id = $1 RETURNING member_id', [memberId]);
    return result.rowCount > 0;
}

export async function branchBelongsToFamily(branchId, familyId) {
    if (branchId === null || branchId === undefined) return true;
    const result = await pool.query(
        'SELECT 1 FROM branch WHERE branch_id = $1 AND family_id = $2',
        [branchId, familyId],
    );
    return result.rowCount > 0;
}

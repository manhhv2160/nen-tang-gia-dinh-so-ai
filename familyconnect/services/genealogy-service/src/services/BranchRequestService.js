import pool from '../config/database.js';
import { Roles } from '../../../../shared/src/enums.js';
import { assertFamilyAccess } from './access.js';
import { conflict, notFound } from '../utils/errors.js';
import { parseId, parseOptionalText, parseRequiredText, failValidation } from '../utils/validation.js';
import * as AuthClient from '../clients/AuthClient.js';
import { sendAuditEvent } from '../clients/AuditClient.js';
import { invalidateCache } from '../cache/redisCache.js';

const requestSelect = `SELECT r.*, b.family_id, b.branch_name, f.family_name
 FROM branch_join_request r JOIN branch b USING (branch_id) JOIN family f USING (family_id)`;
const first = result => result.rows[0] ?? null;

export async function catalog(user) {
    // Only expose names/IDs; never expose member profiles to guests.
    return (await pool.query(`SELECT b.branch_id, b.branch_name, f.family_id, f.family_name,
        EXISTS (SELECT 1 FROM member m WHERE m.family_id=f.family_id AND m.user_id=$1) AS already_member
        FROM branch b JOIN family f USING (family_id)
        ORDER BY f.family_name, b.branch_name, b.branch_id`, [user.userId])).rows;
}
export async function mine(user) {
    return (await pool.query(`${requestSelect} WHERE r.user_id=$1 ORDER BY r.created_at DESC, r.request_id DESC`, [user.userId])).rows;
}
export async function submit(user, body) {
    const branchId = parseId(body?.branch_id, 'branch_id');
    const note = parseOptionalText(body?.note, 'note', 2000) ?? '';
    const account = await AuthClient.getUserById(user.userId);
    if (!account) throw notFound('Không tìm thấy tài khoản');
    const name = parseRequiredText(account.full_name, 'full_name');
    const branch = first(await pool.query('SELECT * FROM branch WHERE branch_id=$1', [branchId]));
    if (!branch) throw notFound('Nhánh không tồn tại');
    if ((await pool.query('SELECT 1 FROM member WHERE family_id=$1 AND user_id=$2', [branch.family_id, user.userId])).rowCount) {
        throw conflict('Bạn đã có hồ sơ gia phả trong dòng họ này');
    }
    try {
        const row = first(await pool.query(`INSERT INTO branch_join_request (user_id, branch_id, applicant_name, note)
            VALUES ($1,$2,$3,$4) RETURNING *`, [user.userId, branchId, name, note]));
        sendAuditEvent({userId:user.userId, action:'CREATE', entityType:'BRANCH_JOIN_REQUEST', entityId:row.request_id, familyId:branch.family_id});
        return row;
    } catch (e) {
        if (e.code === '23505') throw conflict('Bạn đang có yêu cầu chờ duyệt');
        throw e;
    }
}
export async function list(user, familyId) {
    const id = parseId(familyId, 'family_id');
    await assertFamilyAccess(user, id, Roles.FAMILY_ADMIN);
    return (await pool.query(`${requestSelect} WHERE b.family_id=$1 AND (r.status='PENDING' OR (r.status='APPROVED' AND r.role_synced_at IS NULL)) ORDER BY r.created_at, r.request_id`, [id])).rows;
}
async function getRequest(id) {
    const row = first(await pool.query(`${requestSelect} WHERE r.request_id=$1`, [parseId(id)]));
    if (!row) throw notFound('Không tìm thấy yêu cầu');
    return row;
}
export async function candidates(user, id) {
    const row = await getRequest(id);
    await assertFamilyAccess(user, row.family_id, Roles.FAMILY_ADMIN);
    if (row.status !== 'PENDING') throw conflict('Yêu cầu đã được xử lý');
    return (await pool.query(`SELECT member_id, full_name, generation, date_of_birth FROM member
        WHERE family_id=$1 AND branch_id=$2 AND user_id IS NULL AND date_of_death IS NULL
        ORDER BY full_name, member_id`, [row.family_id, row.branch_id])).rows;
}
async function syncRole(row) {
    // Membership is committed first. An unavailable Auth service is retryable without duplicate members.
    try {
        if (!(await pool.query(`SELECT 1 FROM member WHERE member_id=$1 AND user_id=$2 AND is_verified=TRUE`, [row.member_id,row.user_id])).rowCount) return row;
        const account = await AuthClient.promoteUserToFamilyMember(row.user_id);
        if (!account || ![Roles.FAMILY_MEMBER, Roles.FAMILY_ADMIN, Roles.SYSTEM_ADMIN].includes(account.role)) return row;
        const updated = first(await pool.query('UPDATE branch_join_request SET role_synced_at=NOW() WHERE request_id=$1 RETURNING *', [row.request_id]));
        return updated ?? row;
    } catch (error) {
        console.error('[branch-request] Role synchronization failed:', error.message);
        return row;
    }
}
export async function retrySync(user, id) {
    const row = await getRequest(id);
    await assertFamilyAccess(user, row.family_id, Roles.FAMILY_ADMIN);
    if (row.status !== 'APPROVED') throw conflict('Yêu cầu chưa được chấp thuận');
    return row.role_synced_at ? row : syncRole(row);
}
export async function review(user, id, body) {
    const row = await getRequest(id);
    await assertFamilyAccess(user, row.family_id, Roles.FAMILY_ADMIN);
    const decision = body?.decision;
    if (!['APPROVED','REJECTED'].includes(decision)) failValidation({decision:'must be APPROVED or REJECTED'});
    if (String(row.user_id) === String(user.userId)) throw conflict('Không thể tự duyệt yêu cầu của mình');
    const note = parseOptionalText(body?.review_note, 'review_note', 2000) ?? '';
    if (decision === 'REJECTED' && !note) failValidation({review_note:'required when rejecting'});
    const memberId = decision === 'APPROVED' && body?.member_id != null ? parseId(body.member_id,'member_id') : null;
    if (decision === 'APPROVED' && !memberId && body?.create_member !== true) failValidation({member_id:'select an existing member or explicitly create one'});
    if (decision === 'APPROVED' && !(await AuthClient.getUserById(row.user_id))) throw notFound('Tài khoản không còn tồn tại');
    const client = await pool.connect();
    let result;
    try {
        await client.query('BEGIN');
        const locked = first(await client.query(`${requestSelect} WHERE r.request_id=$1 FOR UPDATE OF r`, [row.request_id]));
        if (!locked || locked.status !== 'PENDING') throw conflict('Yêu cầu đã được xử lý');
        let linkedId = null;
        if (decision === 'APPROVED') {
            if ((await client.query('SELECT 1 FROM member WHERE family_id=$1 AND user_id=$2', [locked.family_id,locked.user_id])).rowCount) throw conflict('Tài khoản đã có hồ sơ trong dòng họ này');
            let member;
            if (memberId) {
                member = first(await client.query(`UPDATE member SET user_id=$1, is_verified=TRUE, updated_at=NOW()
                    WHERE member_id=$2 AND family_id=$3 AND branch_id=$4 AND user_id IS NULL AND date_of_death IS NULL RETURNING member_id`,
                    [locked.user_id,memberId,locked.family_id,locked.branch_id]));
                if (!member) throw conflict('Hồ sơ không thuộc nhánh hoặc đã được liên kết');
            } else {
                member = first(await client.query(`INSERT INTO member (family_id, branch_id, user_id, full_name, is_verified)
                    VALUES ($1,$2,$3,$4,TRUE) RETURNING member_id`, [locked.family_id,locked.branch_id,locked.user_id,locked.applicant_name]));
            }
            linkedId = member.member_id;
        }
        result = first(await client.query(`UPDATE branch_join_request SET status=$1, member_id=$2, reviewed_by=$3,
            review_note=$4, reviewed_at=NOW() WHERE request_id=$5 RETURNING *`, [decision,linkedId,user.userId,note,row.request_id]));
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') throw conflict('Tài khoản đã có hồ sơ trong dòng họ này');
        throw error;
    } finally { client.release(); }
    await invalidateCache();
    sendAuditEvent({userId:user.userId, action:decision==='APPROVED'?'VERIFY':'UPDATE', entityType:'BRANCH_JOIN_REQUEST', entityId:row.request_id, familyId:row.family_id});
    return decision === 'APPROVED' ? syncRole(result) : result;
}

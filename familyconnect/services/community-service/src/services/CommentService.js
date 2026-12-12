import { CommentReportReasons, Roles, roleAtLeast } from '../../../../shared/src/enums.js';
import { sendAuditEvent } from '../clients/AuditClient.js';
import * as CommentReportRepository from '../repositories/CommentReportRepository.js';
import * as CommentRepository from '../repositories/CommentRepository.js';
import * as PostRepository from '../repositories/PostRepository.js';
import { assertFamilyAccess } from './access.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';
import {
    failValidation,
    parseChoice,
    parseEnum,
    parseId,
    parseOptionalText,
    parsePagination,
    parseRequiredText,
} from '../utils/validation.js';

const CONTENT_MAX = 5000;
const REPORT_DETAILS_MAX = 1000;
const REPORT_NOTE_MAX = 1000;
const REPORT_STATUSES = ['PENDING', 'RESOLVED', 'REJECTED'];
const RESOLVE_STATUSES = ['RESOLVED', 'REJECTED'];

/** Bình luận không có family_id riêng: lấy family_id từ bài viết rồi mới kiểm tra quyền. */
async function requirePost(user, postId) {
    const post = await PostRepository.findById(postId);
    if (!post) throw notFound('Post not found');
    await assertFamilyAccess(user, post.family_id);
    return post;
}

function assertCanModify(user, comment) {
    // Quản trị dòng họ được kiểm duyệt bình luận; requirePost đã xác nhận đúng dòng họ.
    if (roleAtLeast(user.role, Roles.FAMILY_ADMIN)) return;
    if (String(comment.user_id) !== String(user.userId)) {
        throw forbidden('Chỉ tác giả hoặc quản trị dòng họ mới được sửa bình luận');
    }
}

function assertCanDelete(user, comment) {
    if (user.role === Roles.SYSTEM_ADMIN) return;
    if (String(comment.user_id) !== String(user.userId)) {
        throw forbidden('Chỉ tác giả hoặc quản trị hệ thống mới được xóa bình luận');
    }
}

export async function list(user, query) {
    const postId = parseId(query.post_id, 'post_id');
    await requirePost(user, postId);
    return CommentRepository.listByPost(postId, {
        ...parsePagination(query, 50),
        userId: user.userId,
    });
}

export async function create(user, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        failValidation({ body: 'must be an object' });
    }
    const postId = parseId(body.post_id, 'post_id');
    const content = parseRequiredText(body.content, 'content', CONTENT_MAX);
    const post = await requirePost(user, postId);

    const comment = await CommentRepository.create({
        post_id: postId,
        user_id: user.userId,
        content,
    });
    sendAuditEvent({
        userId: user.userId,
        action: 'CREATE',
        entityType: 'COMMENT',
        entityId: comment.comment_id,
        familyId: post.family_id,
    });
    return comment;
}

export async function update(user, commentId, body) {
    const comment = await CommentRepository.findById(commentId);
    if (!comment) throw notFound('Comment not found');
    const post = await requirePost(user, comment.post_id);
    assertCanModify(user, comment);

    const content = parseRequiredText(body?.content, 'content', CONTENT_MAX);
    const updated = await CommentRepository.update(commentId, content);
    if (!updated) throw notFound('Comment not found');
    sendAuditEvent({
        userId: user.userId,
        action: 'UPDATE',
        entityType: 'COMMENT',
        entityId: commentId,
        familyId: post.family_id,
    });
    return updated;
}

export async function remove(user, commentId) {
    const comment = await CommentRepository.findById(commentId);
    if (!comment) throw notFound('Comment not found');
    const post = await requirePost(user, comment.post_id);
    assertCanDelete(user, comment);

    if (!(await CommentRepository.remove(commentId))) throw notFound('Comment not found');
    sendAuditEvent({
        userId: user.userId,
        action: 'DELETE',
        entityType: 'COMMENT',
        entityId: commentId,
        familyId: post.family_id,
    });
}

export async function report(user, commentId, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        failValidation({ body: 'must be an object' });
    }

    const comment = await CommentRepository.findById(commentId);
    if (!comment) throw notFound('Comment not found');
    const post = await requirePost(user, comment.post_id);

    if (String(comment.user_id) === String(user.userId)) {
        throw forbidden('Không thể báo cáo bình luận của chính mình');
    }

    if (body.reason === undefined) {
        failValidation({ reason: 'required' });
    }
    const reason = parseEnum(CommentReportReasons, body.reason, 'reason');
    const details = parseOptionalText(body.details, 'details', REPORT_DETAILS_MAX) ?? null;

    if (await CommentReportRepository.findMine(commentId, user.userId)) {
        throw conflict('Bạn đã báo cáo bình luận này');
    }

    let report;
    try {
        report = await CommentReportRepository.create({
            comment_id: commentId,
            user_id: user.userId,
            reason,
            details,
        });
    } catch (error) {
        if (error?.code === '23505') {
            throw conflict('Bạn đã báo cáo bình luận này');
        }
        throw error;
    }

    sendAuditEvent({
        userId: user.userId,
        action: 'REPORT',
        entityType: 'COMMENT',
        entityId: commentId,
        familyId: post.family_id,
    });

    return report;
}

/** Danh sách báo cáo bình luận của một dòng họ (quản trị dòng họ xử lý). */
export async function listReports(user, query) {
    const familyId = parseId(query.family_id, 'family_id');
    await assertFamilyAccess(user, familyId, Roles.FAMILY_ADMIN);
    const status = parseChoice(query.status, 'status', REPORT_STATUSES);
    return CommentReportRepository.listByFamily(familyId, {
        status: status ?? null,
        ...parsePagination(query, 50),
    });
}

/** Duyệt hoặc từ chối một báo cáo; chỉ xử lý báo cáo đang PENDING. */
export async function resolveReport(user, reportId, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        failValidation({ body: 'must be an object' });
    }

    const report = await CommentReportRepository.findById(reportId);
    if (!report) throw notFound('Report not found');
    await assertFamilyAccess(user, report.family_id, Roles.FAMILY_ADMIN);

    if (report.status !== 'PENDING') {
        throw conflict('Báo cáo đã được xử lý');
    }
    if (body.status === undefined) {
        failValidation({ status: 'required' });
    }
    const status = parseChoice(body.status, 'status', RESOLVE_STATUSES);
    const note = parseOptionalText(body.note, 'note', REPORT_NOTE_MAX) ?? null;

    const updated = await CommentReportRepository.resolve(reportId, {
        status,
        resolvedBy: user.userId,
        note,
    });
    if (!updated) throw conflict('Báo cáo đã được xử lý');

    sendAuditEvent({
        userId: user.userId,
        action: 'RESOLVE',
        entityType: 'COMMENT_REPORT',
        entityId: reportId,
        familyId: report.family_id,
    });

    return updated;
}

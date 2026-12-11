import { ApiResponse } from '../../../../shared/src/ApiResponse.js';
import * as MemberRepository from '../repositories/MemberRepository.js';
import * as StatsRepository from '../repositories/StatsRepository.js';
import * as RelationshipQueryService from '../services/RelationshipQueryService.js';
import { notFound } from '../utils/errors.js';
import { failValidation, parseId, parseRequiredText } from '../utils/validation.js';

function parseFamilyIds(value) {
    if (typeof value !== 'string' || !value.trim()) {
        failValidation({ family_ids: 'required' });
    }
    const values = value.split(',');
    if (values.length > 50) failValidation({ family_ids: 'must contain at most 50 IDs' });
    return [...new Set(values.map((id) => parseId(id, 'family_ids')))];
}

export async function memberships(req, res) {
    const userId = parseId(req.query.user_id, 'user_id');
    const memberships = await MemberRepository.listMembershipsByUserId(userId);
    return ApiResponse.ok(res, { user_id: userId, memberships });
}

export async function getMember(req, res) {
    const memberId = parseId(req.params.id, 'id');
    const member = await MemberRepository.findById(memberId);
    if (!member) throw notFound('Member not found');
    return ApiResponse.ok(res, member);
}

export async function searchMembers(req, res) {
    const query = parseRequiredText(req.query.q, 'q');
    const familyIds = parseFamilyIds(req.query.family_ids);
    const members = await MemberRepository.search(query, familyIds);
    return ApiResponse.ok(res, members);
}

export async function listFamilyMembers(req, res) {
    const familyId = parseId(req.query.family_id, 'family_id');
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const members = await MemberRepository.listForFamily(familyId, limit);
    return ApiResponse.ok(res, members);
}

export async function relationQuery(req, res) {
    const data = await RelationshipQueryService.query(
        req.query.from_member_id,
        req.query.to_member_id,
    );
    return ApiResponse.ok(res, data);
}

export async function stats(req, res) {
    const familyId = req.query.family_id === undefined
        ? null
        : parseId(req.query.family_id, 'family_id');
    const data = await StatsRepository.getStats(familyId);
    return ApiResponse.ok(res, data);
}

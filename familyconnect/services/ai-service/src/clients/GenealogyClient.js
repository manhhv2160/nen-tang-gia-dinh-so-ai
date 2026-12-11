// Gọi /internal/... của genealogy-service (đồng bộ, timeout, một tầng)
import { AppError } from '../../../../shared/src/AppError.js';
import { callService } from '../../../../shared/src/httpClient.js';
import { config } from '../config/index.js';

const opts = (user, extra = {}) => ({ user: user && { userId: user.id, role: user.role }, timeoutMs: config.timeoutMs, ...extra });

export const GenealogyClient = {
  memberships: (userId) => callService(config.genealogyUrl, '/internal/memberships', { query: { user_id: userId }, timeoutMs: config.timeoutMs }),
  member: (memberId, user) => callService(config.genealogyUrl, `/internal/members/${memberId}`, opts(user)),
  relation: (from, to, user) =>
    callService(config.genealogyUrl, '/internal/relation-query', opts(user, { query: { from_member_id: from, to_member_id: to } })),
  searchMembers: (q, familyIds, limit, user) =>
    callService(config.genealogyUrl, '/internal/members/search', opts(user, { query: { q, family_ids: familyIds.join(','), limit } })),
  listFamilyMembers: (familyId, limit, user) =>
    callService(config.genealogyUrl, '/internal/members/by-family', opts(user, { query: { family_id: familyId, limit } })),
  stats: (familyId, user) =>
    callService(config.genealogyUrl, '/internal/stats', opts(user, { query: { family_id: familyId } })),
};

// Dòng họ của người dùng (hỏi genealogy)
export async function familyIdsOf(user) {
  const data = await GenealogyClient.memberships(user.id);
  return (data?.memberships ?? []).map((m) => String(m.family_id));
}

export async function assertFamilyAccess(user, familyId) {
  if (user.role === 'SYSTEM_ADMIN') return;
  const ids = await familyIdsOf(user);
  if (!ids.includes(String(familyId))) throw AppError.forbidden();
}

// Tìm kiếm theo từ khóa (không phân biệt dấu) trên thành viên và tư liệu di sản

import { AppError } from '../../../../shared/src/AppError.js';
import { GenealogyClient, assertFamilyAccess } from '../clients/GenealogyClient.js';
import { HeritageClient } from '../clients/HeritageClient.js';
import { EmbeddingProvider } from '../providers/EmbeddingProvider.js';
import { tokenize } from './SummarizationService.js';

function normalize(value) {
  return String(value ?? '').toLowerCase();
}

function lexicalScore(query, text) {
  const qTokens = tokenize(query);
  if (!qTokens.length) return 0;
  const hay = normalize(text);
  let score = 0;
  for (const t of qTokens) {
    if (!t) continue;
    if (hay.includes(t)) score += 1;
  }
  // thưởng nhỏ khi khớp nguyên cụm
  const qNorm = tokenize(query).join(' ');
  if (qNorm && normalize(text).includes(qNorm)) score += 1.5;
  return score / (qTokens.length + 1.5);
}

async function rankItems(query, items, textOf, limit) {
  const scoredLexical = items.map((item) => ({ item, lexical: lexicalScore(query, textOf(item)), semantic: 0 }));
  if (!EmbeddingProvider.isEnabled()) {
    return {
      mode: 'KEYWORD',
      items: scoredLexical
        .sort((a, b) => b.lexical - a.lexical)
        .slice(0, limit)
        .map((x) => x.item),
    };
  }

  const [qVec, ...itemVecs] = await EmbeddingProvider.embedMany([query, ...items.map(textOf)]);
  const ranked = scoredLexical.map((entry, i) => {
    const semantic = EmbeddingProvider.cosineSimilarity(qVec, itemVecs[i]);
    // kết hợp điểm ngữ nghĩa và điểm khớp từ khóa để giữ chính xác tên riêng
    const score = semantic * 0.8 + entry.lexical * 0.2;
    return { ...entry, semantic, score };
  });
  ranked.sort((a, b) => b.score - a.score || b.semantic - a.semantic || b.lexical - a.lexical);
  return {
    mode: EmbeddingProvider.mode(),
    items: ranked.slice(0, limit).map((x) => x.item),
  };
}

function dedupeBy(items, key) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const k = item?.[key];
    if (k == null || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export const SemanticSearchService = {
  async search({ user, q, familyId, limit }) {
    await assertFamilyAccess(user, familyId);

    // Lấy pool ứng viên rộng hơn limit để ranking có ý nghĩa.
    const candidateLimit = Math.min(Math.max(limit * 5, 20), 50);
    const terms = [q, ...tokenize(q).filter((t) => t.length > 1)].filter((v, i, arr) => v && arr.indexOf(v) === i).slice(0, 4);

    const memberCalls = terms.map((term) => GenealogyClient.searchMembers(term, [familyId], candidateLimit, user));
    const heritageCalls = terms.map((term) => HeritageClient.search(term, [familyId], candidateLimit, user));
    const results = await Promise.allSettled([...memberCalls, ...heritageCalls]);

    const memberResults = results.slice(0, memberCalls.length);
    const heritageResults = results.slice(memberCalls.length);

    const membersOk = memberResults.filter((r) => r.status === 'fulfilled');
    const heritagesOk = heritageResults.filter((r) => r.status === 'fulfilled');
    if (membersOk.length === 0 && heritagesOk.length === 0) {
      // Cả hai nguồn tìm kiếm đều lỗi: báo 503 thay vì chuyển nguyên lỗi của service khác
      throw AppError.serviceUnavailable('Search backends are unavailable');
    }

    const memberCandidates = dedupeBy(membersOk.flatMap((r) => r.value), 'member_id');
    const heritageCandidates = dedupeBy(heritagesOk.flatMap((r) => r.value), 'heritage_id');

    const memberText = (m) => [m.full_name, m.occupation, m.education, m.address, m.bio, m.generation ? `thế hệ ${m.generation}` : ''].filter(Boolean).join(' ');
    const heritageText = (h) => [h.title, h.heritage_type, h.description, h.content].filter(Boolean).join(' ');

    const [rankedMembers, rankedHeritages] = await Promise.all([
      rankItems(q, memberCandidates, memberText, limit),
      rankItems(q, heritageCandidates, heritageText, limit),
    ]);

    // mode tổng hợp: nếu một bên có semantic thì coi là semantic
    const mode = [rankedMembers.mode, rankedHeritages.mode].includes('KEYWORD')
      ? (rankedMembers.mode !== 'KEYWORD' ? rankedMembers.mode : (rankedHeritages.mode !== 'KEYWORD' ? rankedHeritages.mode : 'KEYWORD'))
      : rankedMembers.mode;

    return {
      query: q,
      mode,
      members: rankedMembers.items.map(({ member_id, full_name, generation }) => ({ member_id, full_name, generation })),
      heritages: rankedHeritages.items.map(({ heritage_id, heritage_type, title }) => ({ heritage_id, heritage_type, title })),
    };
  },
};

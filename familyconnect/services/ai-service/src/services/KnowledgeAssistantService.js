
// Trợ lý hỏi đáp: tìm thông tin liên quan trong gia phả rồi nhờ mô hình ngôn ngữ trả lời dựa trên đó
import { AppError, ErrorCodes } from '../../../../shared/src/AppError.js';
import { normalizeText, tokenize } from './SummarizationService.js';
import { GenealogyClient, assertFamilyAccess } from '../clients/GenealogyClient.js';
import { HeritageClient } from '../clients/HeritageClient.js';
import { LlmProvider } from '../providers/LlmProvider.js';
import { EmbeddingProvider } from '../providers/EmbeddingProvider.js';
import { RelationshipExplainService } from './RelationshipExplainService.js';

// Không đưa 'minh' vào danh sách này: sau khi bỏ dấu nó trùng với tên Minh.
const STOP = new Set('la va cua o trong cho cac nhung mot co khong duoc de den tu voi da se nay do thi ma cung rat ai gi nao the nhu bao nhieu sao khi nao toi ban cho biet hay ve'.split(' '));

function keywords(question) {
  const out = [];
  for (const raw of question.split(/[\s,.?!;:]+/)) {
    const [t] = tokenize(raw);
    if (t && t.length > 1 && !STOP.has(t) && !out.some((k) => tokenize(k)[0] === t)) out.push(raw);
  }
  return out.slice(0, 5);
}

function lexicalScore(query, text) {
  const qTokens = tokenize(query);
  if (!qTokens.length) return 0;
  const hay = String(text ?? '').toLowerCase();
  let score = 0;
  for (const t of qTokens) if (t && hay.includes(t)) score += 1;
  return score / qTokens.length;
}

async function rankByRelevance(question, items, textOf, limit) {
  if (!items.length) return [];
  if (!EmbeddingProvider.isEnabled()) {
    return items
      .map((item) => ({ item, score: lexicalScore(question, textOf(item)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.item);
  }
  const [qVec, ...vecs] = await EmbeddingProvider.embedMany([question, ...items.map(textOf)]);
  return items
    .map((item, i) => {
      const semantic = EmbeddingProvider.cosineSimilarity(qVec, vecs[i]);
      const lexical = lexicalScore(question, textOf(item));
      return { item, score: semantic * 0.8 + lexical * 0.2 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}

export function buildFallbackAnswer(question, memberList, heritageList, familyStats = null, familyMembers = []) {
  const q = String(question ?? '').toLowerCase();
  const people = memberList.map((m) => `${m.full_name}${m.generation ? ` (thế hệ ${m.generation})` : ''}${m.occupation ? `, nghề nghiệp: ${m.occupation}` : ''}${m.address ? `, nơi ở: ${m.address}` : ''}`);
  const docs = heritageList.map((h) => `${h.title} (${h.heritage_type || 'tư liệu'})`);

  if (/(bao nhiêu|mấy|số lượng|có bao nhiêu)/.test(q)) {
    if (/thành viên|người|dân/.test(q) && familyStats?.members_count != null) {
      const gender = familyStats.members_by_gender ?? {};
      return `Dòng họ hiện có ${familyStats.members_count} thành viên: ${gender.MALE ?? 0} nam, ${gender.FEMALE ?? 0} nữ và ${gender.OTHER ?? 0} giới tính khác.`;
    }
    if (/thế hệ/.test(q) && familyStats?.members_by_generation) {
      const generations = Object.entries(familyStats.members_by_generation).map(([generation, count]) => `thế hệ ${generation}: ${count} người`).join('; ');
      return generations ? `Số thành viên theo thế hệ: ${generations}.` : 'Chưa có thông tin thống kê theo thế hệ.';
    }
  }

  if (/(danh sách|liệt kê|ai thuộc|những người|toàn bộ|tất cả).*(thành viên|người)|(?:thành viên|người).*(danh sách|liệt kê)/.test(q) && familyMembers.length) {
    const names = familyMembers.map((m) => `${m.full_name}${m.generation != null ? ` (thế hệ ${m.generation})` : ''}`).join('; ');
    return `Danh sách thành viên trong dòng họ: ${names}.`;
  }

  if (/thế hệ\s*(\d+)|thành viên\s*(?:ở|thuộc)\s*thế hệ\s*(\d+)/.test(q) && familyMembers.length) {
    const match = q.match(/thế hệ\s*(\d+)/);
    const generation = match?.[1];
    const matches = familyMembers.filter((m) => String(m.generation) === String(generation));
    if (matches.length) return `Thành viên thuộc thế hệ ${generation}: ${matches.map((m) => m.full_name).join('; ')}.`;
  }

  if (/nam|nữ/.test(q) && /(danh sách|ai là|bao nhiêu|thành viên|người)./.test(q) && familyMembers.length) {
    const gender = /nữ/.test(q) ? 'FEMALE' : 'MALE';
    const matches = familyMembers.filter((m) => m.gender === gender);
    if (matches.length) return `Danh sách thành viên ${gender === 'FEMALE' ? 'nữ' : 'nam'}: ${matches.map((m) => m.full_name).join('; ')}.`;
  }

  if (/nghề nghiệp|làm nghề|công việc|sống ở|địa chỉ|quê ở/.test(q) && people.length) {
    const m = memberList[0];
    const details = [];
    if (m.occupation) details.push(`nghề nghiệp ${m.occupation}`);
    if (m.address) details.push(`địa chỉ/quê ở ${m.address}`);
    if (m.education) details.push(`học vấn ${m.education}`);
    if (details.length) return `Theo dữ liệu gia phả, ${m.full_name} có ${details.join(', ')}.`;
  }

  if (!people.length && !docs.length) {
    return 'Mình chưa tìm thấy thông tin liên quan trong gia phả cho câu hỏi này. Bạn có thể thử nhập tên cụ thể của thành viên hoặc tên tư liệu di sản.';
  }

  const lines = [];
  if (people.length) {
    lines.push(`Thông tin thành viên liên quan: ${people.slice(0, 5).join('; ')}.`);
  }
  if (docs.length) {
    lines.push(`Tư liệu/di sản liên quan: ${docs.slice(0, 5).join('; ')}.`);
  }

  // trả lời trực tiếp một số dạng câu hỏi phổ biến dựa trên dữ liệu đã tìm được
  if (/(bao nhiêu|mấy|đếm|số lượng)/.test(q) && people.length) {
    lines.unshift(`Mình tìm thấy ${memberList.length} thành viên khớp với câu hỏi trong phạm vi dữ liệu tra được.`);
  } else if (/(là ai|thông tin|tiểu sử|ai là)/.test(q) && people.length) {
    const m = memberList[0];
    const bits = [m.full_name];
    if (m.generation != null) bits.push(`thuộc thế hệ ${m.generation}`);
    if (m.gender) bits.push(`giới tính ${String(m.gender).toLowerCase()}`);
    if (m.occupation) bits.push(`nghề nghiệp ${m.occupation}`);
    if (m.address) bits.push(`địa chỉ ${m.address}`);
    lines.unshift(`Theo dữ liệu gia phả: ${bits.join(', ')}.`);
  } else {
    lines.unshift('Dựa trên thông tin hiện có trong gia phả:');
  }

  lines.push('Lưu ý: câu trả lời này được tổng hợp từ dữ liệu gia phả (chế độ không dùng LLM).');
  return lines.join(' ');
}

function parseRelationNames(question) {
  const text = String(question ?? '').trim();
  const patterns = [
    /^(.+?)\s+(?:là\s+gì|là\s+ai|là\s+người\s+gì)\s+(?:của|với)\s+(.+?)\s*\??$/i,
    /^quan\s+hệ\s+(?:giữa\s+)?(.+?)\s+(?:và|với)\s+(.+?)\s*\??$/i,
    /^(.+?)\s+(?:và|với)\s+(.+?)\s+(?:có|là)\s+(?:quan\s+hệ\s+)?gì\s*\??$/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return { toName: match[1].trim(), fromName: match[2].trim() };
  }
  return null;
}

function findNamedMember(name, familyMembers) {
  const needle = normalizeText(name);
  if (!needle) return null;
  const exact = familyMembers.find((member) => normalizeText(member.full_name) === needle);
  if (exact) return exact;
  return familyMembers
    .filter((member) => normalizeText(member.full_name).includes(needle) || needle.includes(normalizeText(member.full_name)))
    .sort((a, b) => b.full_name.length - a.full_name.length)[0] ?? null;
}

function memberDetailIntent(question) {
  const q = normalizeText(question);
  return /(thong tin|chi tiet|tieu su|la ai|sinh nam nao|sinh khi nao|que quan|que o dau|nghe nghiep|lam nghe gi|dia chi|hoc van|gioi tinh|the he nao|khi nao mat)/.test(q);
}

function formatMemberDate(value) {
  if (!value) return null;
  const date = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : String(value);
}

export function buildMemberDetailsAnswer(question, familyMembers) {
  if (!memberDetailIntent(question)) return null;
  const normalizedQuestion = normalizeText(question);
  const mentioned = familyMembers
    .filter((member) => {
      const name = normalizeText(member.full_name);
      return name.length > 1 && normalizedQuestion.includes(name);
    })
    .sort((a, b) => normalizeText(b.full_name).length - normalizeText(a.full_name).length);

  if (!mentioned.length) {
    return {
      answer: 'Bạn hãy nêu họ tên thành viên cần tra cứu để mình tìm đúng hồ sơ trong gia phả.',
      sources: [],
    };
  }

  const longestName = normalizeText(mentioned[0].full_name).length;
  const matches = mentioned.filter((member) => normalizeText(member.full_name).length === longestName);
  if (matches.length > 1) {
    const options = matches.map((member) => `${member.full_name}${member.generation != null ? ` (thế hệ ${member.generation})` : ''}`).join('; ');
    return {
      answer: `Có nhiều thành viên cùng tên ${matches[0].full_name}. Bạn cho biết thêm thế hệ hoặc nghề nghiệp để mình chọn đúng người: ${options}.`,
      sources: matches.map((member) => ({ type: 'MEMBER', id: String(member.member_id), title: member.full_name })),
    };
  }

  const member = matches[0];
  const genderLabels = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };
  const details = [
    `Họ tên: ${member.full_name}`,
    member.gender ? `Giới tính: ${genderLabels[member.gender] ?? member.gender}` : null,
    member.generation != null ? `Thế hệ: ${member.generation}` : null,
    member.date_of_birth ? `Ngày sinh: ${formatMemberDate(member.date_of_birth)}` : null,
    member.date_of_death ? `Ngày mất: ${formatMemberDate(member.date_of_death)}` : null,
    member.occupation ? `Nghề nghiệp: ${member.occupation}` : null,
    member.education ? `Học vấn: ${member.education}` : null,
    member.address ? `Nơi ở/địa chỉ: ${member.address}` : null,
    member.bio ? `Thông tin thêm: ${member.bio}` : null,
  ].filter(Boolean);
  const detailText = details.slice(1).join('; ') || 'chưa có thông tin chi tiết khác được cập nhật';
  const ending = /[.!?]$/.test(detailText) ? '' : '.';

  return {
    answer: `Thông tin trong gia phả về ${member.full_name}: ${detailText}${ending}`,
    sources: [{ type: 'MEMBER', id: String(member.member_id), title: member.full_name }],
  };
}

async function explainFreeQuestion(question, familyMembers, user) {
  const names = parseRelationNames(question);
  if (!names) return null;
  const to = findNamedMember(names.toName, familyMembers);
  const from = findNamedMember(names.fromName, familyMembers);
  if (!to || !from) return null;
  if (String(to.member_id) === String(from.member_id)) {
    return `${to.full_name} và ${from.full_name} là cùng một người.`;
  }
  const result = await RelationshipExplainService.explain({
    user,
    fromMemberId: String(from.member_id),
    toMemberId: String(to.member_id),
  });
  return result.explanation;
}

export const KnowledgeAssistantService = {
  keywords,

  parseRelationNames,

  async ask({ user, familyId, question, history }) {
    await assertFamilyAccess(user, familyId);

    const members = new Map();
    const heritages = new Map();
    // Tìm theo cả cụm tên trước (ví dụ "Nguyễn Văn Minh") để kết quả khớp đúng người xếp đầu, rồi mới tìm từng từ khóa
    const words = keywords(question);
    const queries = words.length > 1 ? [words.join(' '), ...words] : words;
    const effectiveQueries = queries.length ? queries : [question];
    const candidateLimit = 8;
    const results = await Promise.allSettled(effectiveQueries.flatMap((k) => [
      GenealogyClient.searchMembers(k, [familyId], candidateLimit, user),
      HeritageClient.search(k, [familyId], candidateLimit, user),
    ]));
    const familyDataResults = await Promise.allSettled([
      GenealogyClient.listFamilyMembers(familyId, 200, user),
      HeritageClient.listByFamily(familyId, 100, user),
      GenealogyClient.stats(familyId, user),
    ]);
    const familyMembers = familyDataResults[0].status === 'fulfilled' ? familyDataResults[0].value : [];
    const familyHeritages = familyDataResults[1].status === 'fulfilled' ? familyDataResults[1].value : [];
    const familyStats = familyDataResults[2].status === 'fulfilled' ? familyDataResults[2].value : null;

    const quantityQuestion = /(bao nhiêu|mấy|số lượng|có bao nhiêu)/.test(normalizeText(question));
    const listQuestion = /(danh sách|liệt kê|những người|toàn bộ|tất cả)/.test(normalizeText(question));
    if (quantityQuestion && /(thành viên|người|dân)/.test(normalizeText(question)) && familyStats?.members_count != null) {
      const gender = familyStats.members_by_gender ?? {};
      return {
        answer: `Dòng họ hiện có ${familyStats.members_count} thành viên: ${gender.MALE ?? 0} nam, ${gender.FEMALE ?? 0} nữ và ${gender.OTHER ?? 0} giới tính khác.`,
        mode: 'DATA_FALLBACK',
        sources: familyMembers.slice(0, 8).map((m) => ({ type: 'MEMBER', id: String(m.member_id), title: m.full_name })),
      };
    }
    if (listQuestion && /(thành viên|người)/.test(normalizeText(question)) && familyMembers.length) {
      const names = familyMembers.map((m) => `${m.full_name}${m.generation != null ? ` (thế hệ ${m.generation})` : ''}`).join('; ');
      return {
        answer: `Danh sách thành viên trong dòng họ: ${names}.`,
        mode: 'DATA_FALLBACK',
        sources: familyMembers.map((m) => ({ type: 'MEMBER', id: String(m.member_id), title: m.full_name })),
      };
    }
    if (/tóm tắt/.test(normalizeText(question)) && (familyMembers.length || familyStats)) {
      const gender = familyStats?.members_by_gender ?? {};
      const generations = familyStats?.members_by_generation ? Object.entries(familyStats.members_by_generation).map(([g, n]) => `thế hệ ${g}: ${n} người`).join('; ') : '';
      return {
        answer: `Dòng họ có ${familyStats?.members_count ?? familyMembers.length} thành viên, gồm ${gender.MALE ?? 0} nam và ${gender.FEMALE ?? 0} nữ.${generations ? ` Cơ cấu: ${generations}.` : ''}${familyHeritages.length ? ` Dòng họ có ${familyHeritages.length} tư liệu di sản đã lưu.` : ''}`,
        mode: 'DATA_FALLBACK',
        sources: familyMembers.slice(0, 8).map((m) => ({ type: 'MEMBER', id: String(m.member_id), title: m.full_name })),
      };
    }
    let relationAnswer = null;
    try {
      relationAnswer = await explainFreeQuestion(question, familyMembers, user);
    } catch (err) {
      console.error('[ai-service] không thể tra cứu quan hệ trong câu hỏi:', err.message);
    }
    if (relationAnswer) {
      return {
        answer: relationAnswer,
        mode: 'DATA_FALLBACK',
        sources: [],
      };
    }
    const memberDetails = buildMemberDetailsAnswer(question, familyMembers);
    if (memberDetails) {
      return {
        ...memberDetails,
        mode: 'DATA_FALLBACK',
      };
    }

    for (const item of familyMembers) if (!members.has(item.member_id)) members.set(item.member_id, item);
    for (const item of familyHeritages) if (!heritages.has(item.heritage_id)) heritages.set(item.heritage_id, item);

    // Gom theo đúng thứ tự truy vấn (không theo thứ tự hoàn thành)
    results.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      const [map, key] = i % 2 === 0 ? [members, 'member_id'] : [heritages, 'heritage_id'];
      for (const item of r.value) if (!map.has(item[key])) map.set(item[key], item);
    });
    if (
      results.length
      && results.every((r) => r.status === 'rejected')
      && familyMembers.length === 0
      && familyHeritages.length === 0
      && !familyStats
    ) throw AppError.serviceUnavailable();

    const memberCandidates = [...members.values()];
    const heritageCandidates = [...heritages.values()];

    const memberText = (m) => [m.full_name, m.occupation, m.education, m.address, m.bio, m.generation ? `thế hệ ${m.generation}` : ''].filter(Boolean).join(' ');
    const heritageText = (h) => [h.title, h.heritage_type, h.description, h.content].filter(Boolean).join(' ');

    const [memberList, heritageList] = await Promise.all([
      rankByRelevance(question, memberCandidates, memberText, 8),
      rankByRelevance(question, heritageCandidates, heritageText, 8),
    ]);
    const statsContext = familyStats ? `- Thống kê dòng họ: ${familyStats.members_count} thành viên, ${familyStats.branches_count} nhánh, giới tính ${JSON.stringify(familyStats.members_by_gender ?? {})}, theo thế hệ ${JSON.stringify(familyStats.members_by_generation ?? {})}.` : '';
    const context = [
      statsContext,
      familyMembers.length ? `- Danh sách thành viên: ${familyMembers.map((m) => `${m.full_name}${m.generation != null ? ` (thế hệ ${m.generation})` : ''}${m.gender ? `, giới tính ${m.gender}` : ''}${m.occupation ? `, nghề nghiệp ${m.occupation}` : ''}${m.address ? `, nơi ở ${m.address}` : ''}`).join('; ')}.` : '',
      ...memberList.map((m) => `- Thành viên: ${m.full_name}${m.generation ? ` (thế hệ ${m.generation})` : ''}${m.occupation ? `, nghề nghiệp: ${m.occupation}` : ''}${m.address ? `, nơi ở: ${m.address}` : ''}`),
      ...heritageList.map((h) => `- Tư liệu (${h.heritage_type || 'khác'}): ${h.title}${h.description ? ` - ${String(h.description).slice(0, 120)}` : ''}`),
    ].filter(Boolean).join('\n') || '(Không tìm thấy thông tin liên quan trong gia phả)';

    let answer;
    let mode = 'DATA_FALLBACK';
    if (LlmProvider.isEnabled()) {
      try {
        answer = await LlmProvider.complete({
          system: 'Bạn là trợ lý gia phả của dòng họ. Chỉ trả lời dựa trên thông tin được cung cấp, bằng tiếng Việt, ngắn gọn. '
            + 'Nếu thông tin không đủ, hãy nói rõ là chưa có trong gia phả, không bịa.',
          messages: [
            ...history.map((h) => ({ role: h.role, content: h.content })),
            { role: 'user', content: `Thông tin trong gia phả:\n${context}\n\nCâu hỏi: ${question}` },
          ],
        });
        mode = 'LLM';
      } catch (err) {
        console.error('[ai-service] LLM trả lời lỗi, fallback dữ liệu:', err.message);
        answer = buildFallbackAnswer(question, memberList, heritageList, familyStats, familyMembers);
      }
    } else {
      answer = buildFallbackAnswer(question, memberList, heritageList, familyStats, familyMembers);
    }

    return {
      answer,
      mode,
      sources: [
        ...memberList.map((m) => ({ type: 'MEMBER', id: String(m.member_id), title: m.full_name })),
        ...heritageList.map((h) => ({ type: 'HERITAGE', id: String(h.heritage_id), title: h.title })),
      ],
    };
  },
};

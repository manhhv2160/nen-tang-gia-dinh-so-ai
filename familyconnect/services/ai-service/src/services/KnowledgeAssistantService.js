
// Trợ lý hỏi đáp: tìm thông tin liên quan trong gia phả rồi nhờ mô hình ngôn ngữ trả lời dựa trên đó
import { AppError, ErrorCodes } from '../../../../shared/src/AppError.js';
import { tokenize } from './SummarizationService.js';
import { GenealogyClient, assertFamilyAccess } from '../clients/GenealogyClient.js';
import { HeritageClient } from '../clients/HeritageClient.js';
import { LlmProvider } from '../providers/LlmProvider.js';
import { EmbeddingProvider } from '../providers/EmbeddingProvider.js';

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

function buildFallbackAnswer(question, memberList, heritageList) {
  const q = String(question ?? '').toLowerCase();
  const people = memberList.map((m) => `${m.full_name}${m.generation ? ` (thế hệ ${m.generation})` : ''}${m.occupation ? `, nghề nghiệp: ${m.occupation}` : ''}${m.address ? `, nơi ở: ${m.address}` : ''}`);
  const docs = heritageList.map((h) => `${h.title} (${h.heritage_type || 'tư liệu'})`);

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

export const KnowledgeAssistantService = {
  keywords,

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
    // Gom theo đúng thứ tự truy vấn (không theo thứ tự hoàn thành)
    results.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      const [map, key] = i % 2 === 0 ? [members, 'member_id'] : [heritages, 'heritage_id'];
      for (const item of r.value) if (!map.has(item[key])) map.set(item[key], item);
    });
    if (results.length && results.every((r) => r.status === 'rejected')) throw AppError.serviceUnavailable();

    const memberCandidates = [...members.values()];
    const heritageCandidates = [...heritages.values()];

    const memberText = (m) => [m.full_name, m.occupation, m.education, m.address, m.bio, m.generation ? `thế hệ ${m.generation}` : ''].filter(Boolean).join(' ');
    const heritageText = (h) => [h.title, h.heritage_type, h.description, h.content].filter(Boolean).join(' ');

    const [memberList, heritageList] = await Promise.all([
      rankByRelevance(question, memberCandidates, memberText, 8),
      rankByRelevance(question, heritageCandidates, heritageText, 8),
    ]);
    const context = [
      ...memberList.map((m) => `- Thành viên: ${m.full_name}${m.generation ? ` (thế hệ ${m.generation})` : ''}${m.occupation ? `, nghề nghiệp: ${m.occupation}` : ''}${m.address ? `, nơi ở: ${m.address}` : ''}`),
      ...heritageList.map((h) => `- Tư liệu (${h.heritage_type || 'khác'}): ${h.title}${h.description ? ` - ${String(h.description).slice(0, 120)}` : ''}`),
    ].join('\n') || '(Không tìm thấy thông tin liên quan trong gia phả)';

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
        answer = buildFallbackAnswer(question, memberList, heritageList);
      }
    } else {
      answer = buildFallbackAnswer(question, memberList, heritageList);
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

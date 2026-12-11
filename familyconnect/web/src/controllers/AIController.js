// AI assistant on tree.html: asks relation or free-form family questions.
import { ApiClient } from '../services/ApiClient.js';
import { AIService } from '../services/AIService.js';
import { errorText } from '../utils/ErrorText.js';

// "A là gì của B" / "A là ai của B" / "A với B là gì": tách tên hai người
const PATTERNS = [
  /^(.+?)\s+(?:là\s+gì|là\s+ai|là\s+người\s+gì)\s+(?:của|với)\s+(.+?)\s*\??$/i,
  /^(?:quan\s+hệ\s+(?:giữa\s+)?)(.+?)\s+(?:và|với)\s+(.+?)\s*\??$/i,
];

export function parseRelationQuestion(text) {
  for (const re of PATTERNS) {
    const m = text.trim().match(re);
    if (m) return { to: m[1].trim(), from: m[2].trim() };
  }
  return null;
}

export class AIController {
  constructor() {
    this.ai = new AIService();
    this.api = new ApiClient();
    this.history = [];
    this.membersCache = [];
  }

  init() {
    this.input = document.getElementById('ai-q');
    this.button = document.getElementById('ai-ask');
    this.form = document.getElementById('ai-chat-form');
    this.panel = document.getElementById('ai-chat-panel');
    this.toggle = document.getElementById('ai-chat-toggle');
    this.closeButton = document.getElementById('ai-chat-close');
    this.messages = document.getElementById('ai-chat-messages');
    if (![this.input, this.button, this.form, this.panel, this.toggle, this.closeButton, this.messages].every(Boolean)) return;
    this.toggle.addEventListener('click', () => this.#setOpen(true));
    this.closeButton.addEventListener('click', () => this.#setOpen(false));
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#ask();
    });
    this.panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.#setOpen(false);
    });

    this.#initTools();
  }

  #initTools() {
    this.summaryText = document.getElementById('ai-summary-text');
    this.summaryBtn = document.getElementById('ai-summary-btn');
    this.summaryStatus = document.getElementById('ai-summary-status');
    this.summaryResult = document.getElementById('ai-summary-result');
    this.recommendMember = document.getElementById('ai-recommend-member');
    this.recommendBtn = document.getElementById('ai-recommend-btn');
    this.recommendStatus = document.getElementById('ai-recommend-status');
    this.recommendResult = document.getElementById('ai-recommend-result');

    if (this.summaryBtn && this.summaryText) {
      this.summaryBtn.addEventListener('click', () => this.#summarize());
    }
    if (this.recommendBtn && this.recommendMember) {
      this.recommendBtn.addEventListener('click', () => this.#recommend());
      this.#loadRecommendMembers();
      const familySelect = document.getElementById('family');
      familySelect?.addEventListener('change', () => this.#loadRecommendMembers());
    }
  }

  #setOpen(open) {
    this.panel.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    if (open) this.input.focus();
    else this.toggle.focus();
  }

  async #familyId() {
    const fromUrl = new URLSearchParams(globalThis.location.search).get('family_id');
    if (fromUrl) return fromUrl;
    const select = document.getElementById('family');
    if (select && /^\d+$/.test(select.value)) return select.value;
    const families = await this.api.get('/families');
    return families?.[0]?.family_id ?? null;
  }

  #appendMessage(text, role, isError = false) {
    const message = document.createElement('div');
    message.classList.add('ai-chat-message', `ai-chat-message-${role}`);
    if (isError) message.classList.add('is-error');
    message.textContent = text;
    this.messages.appendChild(message);
    this.messages.scrollTop = this.messages.scrollHeight;
    return message;
  }

  /** Tìm thành viên theo tên;  */
  async #findMember(name, familyId, notes) {
    const found = await this.ai.search(name, familyId, 5);
    if (!found.members.length) throw new Error(`Không tìm thấy thành viên "${name}" trong gia phả.`);
    if (found.members.length > 1) {
      const names = found.members.map((m) => `${m.full_name}${m.generation ? ` (thế hệ ${m.generation})` : ''}`).join('; ');
      notes.push(`Lưu ý: có nhiều người tên "${name}" (${names}); đã chọn ${found.members[0].full_name}.`);
    }
    return found.members[0].member_id;
  }

  async #ask() {
    const text = this.input.value.trim();
    if (!text) return;
    this.#appendMessage(text, 'user');
    this.input.value = '';
    this.button.disabled = true;
    const responseMessage = this.#appendMessage('Đang xử lý…', 'assistant');
    responseMessage.classList.add('is-pending');
    try {
      const familyId = await this.#familyId();
      if (!familyId) throw new Error('Bạn chưa thuộc dòng họ nào.');
      const rel = parseRelationQuestion(text);
      let answer;
      if (rel) {
        const notes = [];
        const [toId, fromId] = await Promise.all([this.#findMember(rel.to, familyId, notes), this.#findMember(rel.from, familyId, notes)]);
        const result = await this.ai.explainRelationship(fromId, toId);
        answer = [result.explanation, ...notes].join(' ');
      } else {
        const result = await this.ai.ask(familyId, text, this.history.slice(-10));
        answer = result.answer;
      }
      this.history.push({ role: 'user', content: text }, { role: 'assistant', content: answer });
      responseMessage.textContent = answer;
      responseMessage.classList.remove('is-pending');
    } catch (err) {
      responseMessage.textContent = err.statusCode === 503
        ? 'Trợ lý AI chưa sẵn sàng, bạn vẫn có thể hỏi quan hệ dạng "A là gì của B?".'
        : errorText(err);
      responseMessage.classList.remove('is-pending');
      responseMessage.classList.add('is-error');
    } finally {
      this.button.disabled = false;
      this.input.focus();
    }
  }

  #setStatus(el, text, isError = false) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', Boolean(isError));
  }

  async #summarize() {
    if (!this.summaryText || !this.summaryBtn) return;
    const text = this.summaryText.value.trim();
    if (!text) {
      this.#setStatus(this.summaryStatus, 'Vui lòng nhập nội dung cần tóm tắt.', true);
      return;
    }
    this.summaryBtn.disabled = true;
    this.#setStatus(this.summaryStatus, 'Đang tóm tắt...');
    if (this.summaryResult) this.summaryResult.textContent = '';
    try {
      const result = await this.ai.summarize(text);
      if (this.summaryResult) this.summaryResult.textContent = result?.summary || 'Không có nội dung tóm tắt.';
      this.#setStatus(this.summaryStatus, '');
    } catch (err) {
      this.#setStatus(this.summaryStatus, errorText(err), true);
    } finally {
      this.summaryBtn.disabled = false;
    }
  }

  async #loadRecommendMembers() {
    if (!this.recommendMember) return;
    try {
      const familyId = await this.#familyId();
      if (!familyId) return;
      const members = await this.#fetchAllMembers(familyId);
      this.membersCache = Array.isArray(members) ? members : [];
      const current = this.recommendMember.value;
      this.recommendMember.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Chọn thành viên...';
      this.recommendMember.appendChild(placeholder);
      for (const m of this.membersCache) {
        const opt = document.createElement('option');
        opt.value = String(m.member_id);
        opt.textContent = m.full_name + (m.generation ? ` (thế hệ ${m.generation})` : '');
        this.recommendMember.appendChild(opt);
      }
      if (current && this.membersCache.some((m) => String(m.member_id) === current)) {
        this.recommendMember.value = current;
      }
    } catch {
      
    }
  }

  async #fetchAllMembers(familyId) {
    const pageSize = 100;
    const out = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await this.api.get('/members', { query: { family_id: familyId, limit: pageSize, offset, sort: 'generation' } });
      if (!Array.isArray(page)) break;
      out.push(...page);
      if (page.length < pageSize) break;
    }
    return out;
  }

  async #recommend() {
    if (!this.recommendBtn || !this.recommendMember) return;
    const memberId = this.recommendMember.value;
    if (!memberId) {
      this.#setStatus(this.recommendStatus, 'Vui lòng chọn một thành viên.', true);
      return;
    }
    this.recommendBtn.disabled = true;
    this.#setStatus(this.recommendStatus, 'Đang tải gợi ý...');
    if (this.recommendResult) this.recommendResult.replaceChildren();
    try {
      const data = await this.ai.recommendations(memberId, 5);
      this.#renderRecommendations(data);
      this.#setStatus(this.recommendStatus, '');
    } catch (err) {
      this.#setStatus(this.recommendStatus, errorText(err), true);
    } finally {
      this.recommendBtn.disabled = false;
    }
  }

  #renderRecommendations(data) {
    if (!this.recommendResult) return;
    this.recommendResult.replaceChildren();
    const members = Array.isArray(data?.related_members) ? data.related_members : [];
    const resources = Array.isArray(data?.resources) ? data.resources : [];

    const makeSection = (title, items, renderItem) => {
      const wrap = document.createElement('div');
      const h = document.createElement('h4');
      h.textContent = title;
      wrap.appendChild(h);
      if (!items.length) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'Chưa có gợi ý.';
        wrap.appendChild(p);
        return wrap;
      }
      const ul = document.createElement('ul');
      ul.className = 'list';
      for (const item of items) ul.appendChild(renderItem(item));
      wrap.appendChild(ul);
      return wrap;
    };

    this.recommendResult.appendChild(makeSection('Thành viên liên quan', members, (m) => {
      const li = document.createElement('li');
      li.textContent = `${m.full_name} — ${m.reason || 'Liên quan'}`;
      return li;
    }));

    this.recommendResult.appendChild(makeSection('Tư liệu/di sản liên quan', resources, (r) => {
      const li = document.createElement('li');
      li.textContent = `${r.title} — ${r.reason || 'Liên quan'}`;
      return li;
    }));
  }
}

if (typeof document !== 'undefined' && document.body?.dataset.page === 'tree') {
  new AIController().init();
}

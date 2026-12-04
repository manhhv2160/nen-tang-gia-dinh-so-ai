// Ô "Trợ lý AI" trên tree.html: hỏi quan hệ kiểu "Khang là gì của Cúc?" hoặc hỏi tự do về gia phả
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
    if (m) return { to: m[1].trim(), from: m[2].trim() }; // "Khang là gì của Cúc": Khang là `to`, Cúc là `from`
  }
  return null;
}

export class AIController {
  constructor() {
    this.ai = new AIService();
    this.api = new ApiClient();
    this.history = [];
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

  /** Tìm thành viên theo tên; trả member_id của kết quả đầu tiên, hoặc ném lỗi dễ hiểu. */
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
}

if (typeof document !== 'undefined' && document.body?.dataset.page === 'tree') {
  new AIController().init();
}

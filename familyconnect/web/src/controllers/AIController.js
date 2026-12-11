// AI assistant on tree.html: asks relation or free-form family questions.
import { ApiClient } from '../services/ApiClient.js';
import { AIService } from '../services/AIService.js';
import { errorText } from '../utils/ErrorText.js';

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
      const result = await this.ai.ask(familyId, text, this.history.slice(-10));
      const answer = result.answer;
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

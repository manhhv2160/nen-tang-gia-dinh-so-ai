// Trang quản trị: người dùng, xác minh thành viên, nhật ký hệ thống
import { AuthGuard } from '../components/AuthGuard.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { ApiClient } from '../services/ApiClient.js';
import { Labels } from '../constants/Enums.js';
import { errorText } from '../utils/ErrorText.js';

// ---- Lớp gọi API: để ngay trong file này (không thêm file mới) ----
class AdminService extends ApiClient {
  listUsers({ q, role } = {}) {
    return this.get('/users', { query: { q, role } });
  }

  changeRole(userId, role) {
    return this.request('PUT', `/users/${userId}/role`, { body: { role } });
  }

  /** Lấy họ tên theo danh sách user_id (tối đa 50), trả Map id -> họ tên. */
  async lookupNames(ids) {
    const unique = [...new Set(ids.filter(Boolean))].slice(0, 50);
    if (!unique.length) return new Map();
    const list = await this.get('/user-lookup', { query: { ids: unique.join(',') } });
    return new Map(list.map((u) => [String(u.user_id), u.full_name]));
  }

  families() {
    return this.get('/families');
  }

  createFamily(payload) {
    return this.post('/families', payload);
  }

  removeFamily(familyId) {
    return this.delete(`/families/${familyId}`);
  }

  /** Thành viên chưa xác minh của một dòng họ. */
  pendingMembers(familyId) {
    return this.get('/members', { query: { family_id: familyId, is_verified: false } });
  }

  verifyMember(memberId) {
    return this.post(`/members/${memberId}/verify`);
  }

  verifyUser(userId) {
    return this.request('PUT', `/users/${userId}/verify`, { body: {} });
  }

  deleteUser(userId) {
    return this.delete(`/users/${userId}`);
  }
}

class ReportService extends ApiClient {
  /** Nhật ký hệ thống (SYSTEM_ADMIN): GET /audit-logs. filters: user_id, action, entity_type, entity_id, from, to, sort, limit, offset. */
  auditLogs(filters = {}) {
    return this.getList('/audit-logs', { query: filters });
  }
}

const $ = (id) => document.getElementById(id);
const pad = (x) => String(x).padStart(2, '0');
const fmt = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso)
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const ACTION_TEXT = { CREATE: 'Tạo mới', UPDATE: 'Cập nhật', DELETE: 'Xóa', LOGIN: 'Đăng nhập', LOGIN_FAILED: 'Đăng nhập sai', ROLE_CHANGE: 'Đổi vai trò', VERIFY: 'Xác minh' };
const ENTITY_TEXT = { USER: 'Tài khoản', FAMILY: 'Dòng họ', BRANCH: 'Nhánh', MEMBER: 'Thành viên', RELATIONSHIP: 'Quan hệ', MARRIAGE: 'Hôn nhân', POST: 'Bài đăng', COMMENT: 'Bình luận', REACTION: 'Cảm xúc', EVENT: 'Sự kiện', RSVP: 'Phản hồi', HERITAGE: 'Di sản' };
const PAGE_SIZE = 10;

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}
function row(...cells) {
  const tr = document.createElement('tr');
  for (const c of cells) {
    const td = document.createElement('td');
    if (c instanceof Node) td.append(c); else td.textContent = c ?? '';
    tr.append(td);
  }
  return tr;
}

export class AdminController {
  constructor({ admin, report } = {}) {
    this.admin = admin ?? new AdminService();
    this.report = report ?? new ReportService();
    this.auditPage = 1;
    this.auditTotalPages = 0;
    this.auditRequestId = 0;
  }

  async init() {
    const user = AuthGuard.require('SYSTEM_ADMIN');
    if (!user) return;
    this.me = user;
    $('users-search')?.addEventListener('click', () => this.loadUsers());
    $('users-q')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.loadUsers();
    });
    $('users-role')?.addEventListener('change', () => this.loadUsers());
    $('audit-search')?.addEventListener('click', () => this.searchAudit());
    $('audit-reset')?.addEventListener('click', () => this.resetAudit());
    $('family-create-form')?.addEventListener('submit', (event) => this.createFamily(event));
    await Promise.allSettled([this.loadUsers(), this.loadFamilies(), this.loadAudit(false), this.loadPending()]);
  }

  #notice(id, message) {
    const box = $(id);
    if (!box) return;
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  // ---- Người dùng
  async loadUsers() {
    const body = $('users-body');
    if (!body) return;
    this.#notice('users-notice', '');
    try {
      const q = $('users-q')?.value?.trim() ?? '';
      const role = $('users-role')?.value ?? '';
      const users = await this.admin.listUsers({ q, role });
      body.replaceChildren();
      if (!users.length) return body.append(row('', 'Không có người dùng nào', '', '', ''));
      for (const u of users) body.append(this.#userRow(u));
      EnumBinder.bindAll(body);
    } catch (err) {
      body.replaceChildren(row('', 'Không tải được danh sách người dùng', '', '', ''));
      this.#notice('users-notice', errorText(err));
    }
  }

  #userRow(u) {
    const isSelf = String(u.user_id) === String(this.me.userId);
    let cellRole;
    let cellAction = '';
    if (u.role === 'SYSTEM_ADMIN' || isSelf) {
      cellRole = Labels.Roles[u.role] ?? u.role;
    } else {
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Vai trò');
      select.setAttribute('data-enum', 'Roles');
      select.setAttribute('data-enum-exclude', 'SYSTEM_ADMIN');
      select.setAttribute('data-enum-selected', u.role);
      const save = el('button', 'Lưu', 'btn small');
      save.type = 'button';
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await this.admin.changeRole(u.user_id, select.value);
          this.#notice('users-notice', `Đã đổi vai trò của ${u.full_name || u.email}.`);
          await this.loadUsers();
        } catch (err) {
          this.#notice('users-notice', errorText(err));
        } finally {
          save.disabled = false;
        }
      });
      cellRole = select;
      const actions = el('span', undefined, 'row');
      actions.append(save);
      if (u.role === 'GUEST') {
        const verify = el('button', 'Duyệt', 'btn small');
        verify.type = 'button';
        verify.addEventListener('click', async () => {
          verify.disabled = true;
          try {
            await this.admin.verifyUser(u.user_id);
            this.#notice('users-notice', `Đã duyệt tài khoản ${u.full_name || u.email}.`);
            await this.loadUsers();
          } catch (err) {
            this.#notice('users-notice', errorText(err));
          } finally {
            verify.disabled = false;
          }
        });
        actions.append(verify);
      }
      const remove = el('button', 'Xóa', 'btn danger small');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!confirm(`Bạn có chắc muốn xóa người dùng ${u.full_name || u.email}?`)) return;
        remove.disabled = true;
        try {
          await this.admin.deleteUser(u.user_id);
          this.#notice('users-notice', `Đã xóa người dùng ${u.full_name || u.email}.`);
          await this.loadUsers();
        } catch (err) {
          this.#notice('users-notice', errorText(err));
        } finally {
          remove.disabled = false;
        }
      });
      actions.append(remove);
      cellAction = actions;
    }
    return row(String(u.user_id), u.full_name || '', u.email, cellRole, cellAction);
  }

  async loadFamilies() {
    const body = $('families-body');
    const notice = $('families-notice');
    if (!body) return;
    if (notice) { notice.textContent = 'Đang tải danh sách dòng họ...'; notice.classList.remove('error'); }
    try {
      const families = await this.admin.families();
      body.replaceChildren();
      if (!families.length) {
        body.append(row('', 'Chưa có dòng họ nào', '', '', ''));
        if (notice) notice.textContent = '';
        return;
      }
      for (const family of families) {
        const actions = el('span', undefined, 'row');
        const view = el('a', 'Xem cây', 'btn secondary small');
        view.href = `tree.html?${new URLSearchParams({ family_id: family.family_id })}`;
        const remove = el('button', 'Xóa', 'btn danger small');
        remove.type = 'button';
        remove.addEventListener('click', async () => {
          if (!confirm(`Bạn có chắc muốn xóa dòng họ ${family.family_name}?`)) return;
          remove.disabled = true;
          try {
            await this.admin.removeFamily(family.family_id);
            if (notice) notice.textContent = `Đã xóa dòng họ ${family.family_name}.`;
            await this.loadFamilies();
          } catch (err) {
            if (notice) { notice.textContent = errorText(err); notice.classList.add('error'); }
          } finally {
            remove.disabled = false;
          }
        });
        actions.append(view, remove);
        body.append(row(family.family_id, family.family_name, family.origin_place, family.description, actions));
      }
      if (notice) notice.textContent = `Đã tải ${families.length} dòng họ.`;
    } catch (err) {
      body.replaceChildren(row('', 'Không tải được danh sách dòng họ', '', '', ''));
      if (notice) { notice.textContent = errorText(err); notice.classList.add('error'); }
    }
  }

  async createFamily(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const data = new FormData(form);
    const payload = {
      family_name: String(data.get('family_name') ?? '').trim(),
      origin_place: String(data.get('origin_place') ?? '').trim(),
      description: String(data.get('description') ?? '').trim(),
    };
    if (!payload.family_name) return this.#notice('families-notice', 'Vui lòng nhập tên dòng họ.');
    submit.disabled = true;
    try {
      await this.admin.createFamily(payload);
      this.#notice('families-notice', `Đã tạo dòng họ ${payload.family_name}.`);
      form.reset();
      await this.loadFamilies();
    } catch (err) {
      this.#notice('families-notice', errorText(err));
    } finally {
      submit.disabled = false;
    }
  }

  // ---- Chờ xác minh
  async loadPending() {
    const list = $('pending-list');
    if (!list) return;
    list.replaceChildren();
    try {
      const families = await this.admin.families();
      let count = 0;
      for (const f of families.slice(0, 10)) {
        const members = await this.admin.pendingMembers(f.family_id);
        for (const m of members) {
          count += 1;
          const li = el('li', `${m.full_name} `);
          li.append(el('span', `· ${f.family_name}`, 'muted'));
          const ok = el('button', 'Duyệt', 'btn small');
          ok.type = 'button';
          ok.addEventListener('click', async () => {
            ok.disabled = true;
            try {
              await this.admin.verifyMember(m.member_id);
              li.remove();
            } catch (err) {
              ok.disabled = false;
              this.#notice('pending-notice', errorText(err));
            }
          });
          const wrap = el('span', undefined, 'row');
          wrap.append(ok);
          li.append(wrap);
          list.append(li);
        }
      }
      if (!count) list.append(el('li', 'Không có thành viên nào chờ xác minh', 'muted'));
    } catch (err) {
      list.append(el('li', 'Không tải được danh sách', 'muted'));
      this.#notice('pending-notice', errorText(err));
    }
  }

  // ---- Nhật ký hệ thống
  #auditFilters() {
    const f = { sort: '-created_at' };
    for (const [key, id] of [['family_id', 'audit-family-id'], ['action', 'audit-action'], ['entity_type', 'audit-entity'], ['user_id', 'audit-user']]) {
      const v = $(id)?.value?.trim() ?? '';
      if (v) f[key] = v;
    }
    const from = $('audit-from')?.value ?? '';
    const to = $('audit-to')?.value ?? '';
    if (from) f.from = new Date(`${from}T00:00:00`).toISOString();
    if (to) f.to = new Date(`${to}T23:59:59`).toISOString();
    return f;
  }

  async loadAudit(page = this.auditPage) {
    const body = $('audit-body');
    if (!body) return;
    this.auditPage = page;
    const requestId = ++this.auditRequestId;
    this.#notice('audit-notice', 'Đang tải nhật ký...');
    this.#notice('audit-summary', '');
    this.#renderAuditPagination(true);
    try {
      const result = await this.report.auditLogs({
        ...this.#auditFilters(),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      if (requestId !== this.auditRequestId) return;
      if (!result || !Array.isArray(result.items) || !Number.isSafeInteger(result.total) || result.total < 0) {
        throw new TypeError('Phản hồi nhật ký không hợp lệ');
      }
      const totalPages = Math.ceil(result.total / PAGE_SIZE);
      if (page > totalPages && totalPages > 0) return this.loadAudit(totalPages);
      this.auditPage = totalPages === 0 ? 1 : page;
      this.auditTotalPages = totalPages;
      let names = new Map();
      try { names = await this.admin.lookupNames(result.items.map((l) => l.user_id)); } catch { /* chỉ mất tên hiển thị */ }
      if (requestId !== this.auditRequestId) return;
      body.replaceChildren();
      for (const l of result.items) {
        const who = l.user_id ? `#${l.user_id}${names.get(String(l.user_id)) ? ` · ${names.get(String(l.user_id))}` : ''}` : 'Hệ thống';
        const what = `${ENTITY_TEXT[l.entity_type] ?? l.entity_type}${l.entity_id ? ` #${l.entity_id}` : ''}`;
        body.append(row(fmt(l.created_at), who, ACTION_TEXT[l.action] ?? l.action, what, l.family_id ?? ''));
      }
      if (!result.items.length) body.append(row('', '', 'Chưa có nhật ký nào', '', ''));
      this.#notice('audit-notice', '');
      const firstLog = result.total ? (this.auditPage - 1) * PAGE_SIZE + 1 : 0;
      const lastLog = Math.min(this.auditPage * PAGE_SIZE, result.total);
      this.#notice('audit-summary', `Đang hiển thị ${firstLog}-${lastLog} trên ${result.total} log hệ thống.`);
      this.#renderAuditPagination(false);
    } catch (err) {
      if (requestId !== this.auditRequestId) return;
      body.replaceChildren(row('', '', 'Không tải được nhật ký', '', ''));
      this.#renderAuditPagination(false);
      this.#notice('audit-summary', '');
      this.#notice('audit-notice', errorText(err));
    }
  }

  #renderAuditPagination(disabled) {
    const pagination = $('audit-pagination');
    if (!pagination) return;
    pagination.replaceChildren();

    let firstPage = 1;
    let lastPage = Math.min(5, this.auditTotalPages);
    if (this.auditTotalPages > 5 && this.auditPage > 3) {
      firstPage = this.auditPage >= this.auditTotalPages - 2
        ? this.auditTotalPages - 4
        : this.auditPage - 2;
      lastPage = firstPage + 4;
    }
    if (firstPage > 1) pagination.append(el('span', '…', 'muted'));
    for (let page = firstPage; page <= lastPage; page += 1) {
      const button = el('button', String(page), 'btn secondary small');
      button.type = 'button';
      button.setAttribute('aria-label', `Trang ${page}`);
      if (page === this.auditPage) button.setAttribute('aria-current', 'page');
      button.disabled = disabled || page === this.auditPage;
      button.addEventListener('click', () => this.loadAudit(page));
      pagination.append(button);
    }
    if (lastPage < this.auditTotalPages) pagination.append(el('span', '…', 'muted'));

    if (this.auditPage > 1) {
      const previous = el('button', 'Trước', 'btn secondary small');
      previous.type = 'button';
      previous.disabled = disabled;
      previous.addEventListener('click', () => this.loadAudit(this.auditPage - 1));
      pagination.append(previous);
    }

    if (this.auditPage < this.auditTotalPages) {
      const next = el('button', 'Sau', 'btn secondary small');
      next.type = 'button';
      next.disabled = disabled;
      next.addEventListener('click', () => this.loadAudit(this.auditPage + 1));
      pagination.append(next);
    }
  }

  searchAudit() {
    this.auditPage = 1;
    this.auditTotalPages = 0;
    this.loadAudit(1);
  }

  resetAudit() {
    for (const id of ['audit-family-id', 'audit-user', 'audit-action', 'audit-entity', 'audit-from', 'audit-to']) {
      const field = $(id);
      if (field) field.value = '';
    }
    this.searchAudit();
  }
}

// Trang quản trị: người dùng, xác minh thành viên, nhật ký hệ thống
import { AuthGuard } from '../components/AuthGuard.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { ApiClient } from '../services/ApiClient.js';
import { Labels } from '../constants/Enums.js';
import { errorText } from '../utils/ErrorText.js';
import { AppConfig } from '../constants/AppConfig.js';
import { StorageHelper } from '../utils/StorageHelper.js';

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

  /** Báo cáo bình luận của một dòng họ (quản trị dòng họ xử lý). */
  commentReports(familyId, status) {
    return this.get('/comments/reports', { query: { family_id: familyId, status } });
  }

  resolveCommentReport(reportId, payload) {
    return this.patch(`/comments/reports/${reportId}`, payload);
  }

  deleteComment(commentId) {
    return this.delete(`/comments/${commentId}`);
  }
}

class ReportService extends ApiClient {
  /** Nhật ký hệ thống (SYSTEM_ADMIN): GET /audit-logs. filters: user_id, action, entity_type, entity_id, from, to, sort, limit, offset. */
  auditLogs(filters = {}) {
    return this.getList('/audit-logs', { query: filters });
  }
}

class BackupService {
  async download() {
    const response = await fetch(`${AppConfig.API_BASE_URL}/admin/backup`, {
      headers: { Authorization: `Bearer ${StorageHelper.getToken() ?? ''}` },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.message ?? 'Không tải được bản sao lưu.');
    }
    const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/i)?.[1]
      ?? 'familyconnect-backup.fcbak';
    return { blob: await response.blob(), filename };
  }

  async restore(file) {
    const response = await fetch(`${AppConfig.API_BASE_URL}/admin/restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${StorageHelper.getToken() ?? ''}`,
        'Content-Type': 'application/octet-stream',
        Accept: 'application/json',
      },
      body: file,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      throw new Error(payload?.message ?? 'Không khôi phục được bản sao lưu.');
    }
    return payload;
  }
}

const $ = (id) => document.getElementById(id);
const pad = (x) => String(x).padStart(2, '0');
const fmt = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso)
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const ACTION_TEXT = { CREATE: 'Tạo mới', UPDATE: 'Cập nhật', DELETE: 'Xóa', REPORT: 'Báo cáo', RESOLVE: 'Xử lý báo cáo', LOGIN: 'Đăng nhập', LOGIN_FAILED: 'Đăng nhập sai', ROLE_CHANGE: 'Đổi vai trò', VERIFY: 'Xác minh' };
const ENTITY_TEXT = { USER: 'Tài khoản', FAMILY: 'Dòng họ', BRANCH: 'Nhánh', MEMBER: 'Thành viên', RELATIONSHIP: 'Quan hệ', MARRIAGE: 'Hôn nhân', POST: 'Bài đăng', COMMENT: 'Bình luận', COMMENT_REPORT: 'Báo cáo bình luận', REACTION: 'Cảm xúc', EVENT: 'Sự kiện', RSVP: 'Phản hồi', HERITAGE: 'Di sản' };
const REPORT_STATUS_TEXT = { PENDING: 'Chờ xử lý', RESOLVED: 'Đã duyệt', REJECTED: 'Đã từ chối' };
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
  constructor({ admin, report, backup } = {}) {
    this.admin = admin ?? new AdminService();
    this.report = report ?? new ReportService();
    this.backup = backup ?? new BackupService();
    this.auditPage = 1;
    this.auditTotalPages = 0;
    this.auditRequestId = 0;
  }

  async init() {
    const user = AuthGuard.require('FAMILY_ADMIN');
    if (!user) return;
    this.me = user;
    $('reports-family')?.addEventListener('change', () => this.loadReports());
    $('reports-status')?.addEventListener('change', () => this.loadReports());

    if (user.role !== 'SYSTEM_ADMIN') {
      for (const section of document.querySelectorAll('[data-system-admin-only]')) {
        section.hidden = true;
      }
      await this.loadReports();
      return;
    }

    $('users-search')?.addEventListener('click', () => this.loadUsers());
    $('users-q')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.loadUsers();
    });
    $('users-role')?.addEventListener('change', () => this.loadUsers());
    $('audit-search')?.addEventListener('click', () => this.searchAudit());
    $('audit-reset')?.addEventListener('click', () => this.resetAudit());
    $('family-create-form')?.addEventListener('submit', (event) => this.createFamily(event));
    $('backup-download')?.addEventListener('click', () => this.downloadBackup());
    $('backup-restore')?.addEventListener('click', () => this.restoreBackup());
    $('backup-file')?.addEventListener('change', () => {
      const file = $('backup-file')?.files?.[0];
      const button = $('backup-restore');
      if (button) button.disabled = !file;
      if (file) this.#notice('backup-notice', `Đã chọn ${file.name}.`);
    });
    await Promise.allSettled([this.loadUsers(), this.loadFamilies(), this.loadAudit(false), this.loadPending()]);
    await this.loadReports();
  }

  #notice(id, message) {
    const box = $(id);
    if (!box) return;
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  async downloadBackup() {
    const button = $('backup-download');
    if (button) button.disabled = true;
    this.#notice('backup-notice', 'Đang tạo bản sao lưu toàn bộ dữ liệu...');
    try {
      const { blob, filename } = await this.backup.download();
      const url = URL.createObjectURL(blob);
      const link = el('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.#notice('backup-notice', 'Đã tải bản sao lưu FamilyConnect.');
    } catch (error) {
      this.#notice('backup-notice', errorText(error));
    } finally {
      if (button) button.disabled = false;
    }
  }

  async restoreBackup() {
    const input = $('backup-file');
    const file = input?.files?.[0];
    if (!file) {
      this.#notice('backup-notice', 'Vui lòng chọn tệp sao lưu trước.');
      return;
    }
    if (!globalThis.confirm(
      `Khôi phục từ "${file.name}" sẽ thay thế toàn bộ 6 database và ảnh/tệp tải lên hiện tại. Thao tác không thể hoàn tác. Bạn đã tạo bản sao lưu dữ liệu hiện tại và muốn tiếp tục?`,
    )) return;

    const button = $('backup-restore');
    if (button) button.disabled = true;
    this.#notice('backup-notice', 'Đang kiểm tra và khôi phục dữ liệu. Không đóng trang...');
    try {
      await this.backup.restore(file);
      input.value = '';
      this.#notice('backup-notice', 'Đã khôi phục toàn bộ database và ảnh/tệp tải lên.');
    } catch (error) {
      this.#notice('backup-notice', errorText(error));
    } finally {
      if (button) button.disabled = !input?.files?.length;
    }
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

  // ---- Kiểm duyệt báo cáo bình luận
  async loadReports() {
    const list = $('reports-list');
    const familySelect = $('reports-family');
    if (!list || !familySelect) return;
    this.#notice('reports-notice', 'Đang tải báo cáo...');
    try {
      if (!familySelect.options.length) {
        const families = await this.admin.families();
        familySelect.replaceChildren();
        for (const family of families) {
          const option = el('option', family.family_name);
          option.value = family.family_id;
          familySelect.append(option);
        }
      }
      const familyId = familySelect.value;
      if (!familyId) {
        list.replaceChildren(el('li', 'Chưa có dòng họ nào.', 'muted'));
        this.#notice('reports-notice', '');
        return;
      }

      const reports = await this.admin.commentReports(familyId, $('reports-status')?.value ?? 'PENDING');
      list.replaceChildren();
      if (!reports.length) {
        list.append(el('li', 'Không có báo cáo nào.', 'muted'));
        this.#notice('reports-notice', '');
        return;
      }

      let names = new Map();
      try {
        names = await this.admin.lookupNames(reports.flatMap((r) => [r.user_id, r.comment_author_id]));
      } catch { /* giữ tên dạng #id */ }
      for (const report of reports) list.append(this.#reportRow(report, names));
      this.#notice('reports-notice', `${reports.length} báo cáo.`);
    } catch (err) {
      list.replaceChildren(el('li', 'Không tải được danh sách báo cáo.', 'muted'));
      this.#notice('reports-notice', errorText(err));
    }
  }

  #reportRow(report, names) {
    const li = el('li');
    const reporter = names.get(String(report.user_id)) || `#${report.user_id}`;
    const author = names.get(String(report.comment_author_id)) || `#${report.comment_author_id}`;
    li.append(el('div', `${Labels.CommentReportReasons[report.reason] ?? report.reason} · ${reporter} báo cáo · ${fmt(report.created_at)}`));
    li.append(el('div', `Bình luận của ${author}: "${report.comment_content}"`, 'muted'));
    if (report.details) li.append(el('div', `Mô tả: ${report.details}`, 'muted'));
    li.append(el('span', REPORT_STATUS_TEXT[report.status] ?? report.status, `badge ${report.status === 'PENDING' ? 'warn' : 'ok'}`));
    if (report.resolution_note) li.append(el('div', `Ghi chú: ${report.resolution_note}`, 'muted'));

    const actions = el('span', undefined, 'row');
    if (report.status === 'PENDING') {
      const approve = el('button', 'Duyệt', 'btn small');
      approve.type = 'button';
      approve.addEventListener('click', () => this.#resolveReport(report, 'RESOLVED', approve));
      const reject = el('button', 'Từ chối', 'btn secondary small');
      reject.type = 'button';
      reject.addEventListener('click', () => this.#resolveReport(report, 'REJECTED', reject));
      actions.append(approve, reject);
    }
    if (this.me.role === 'SYSTEM_ADMIN') {
      const remove = el('button', 'Xóa bình luận', 'btn danger small');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!globalThis.confirm(`Xóa bình luận của ${author}?`)) return;
        remove.disabled = true;
        try {
          await this.admin.deleteComment(report.comment_id);
          this.#notice('reports-notice', 'Đã xóa bình luận vi phạm.');
          await this.loadReports();
        } catch (err) {
          remove.disabled = false;
          this.#notice('reports-notice', errorText(err));
        }
      });
      actions.append(remove);
    }
    li.append(actions);
    return li;
  }

  async #resolveReport(report, status, button) {
    const note = globalThis.prompt('Ghi chú xử lý (không bắt buộc):', '');
    if (note === null) return;
    button.disabled = true;
    try {
      await this.admin.resolveCommentReport(report.report_id, { status, note: note.trim() || undefined });
      this.#notice('reports-notice', status === 'RESOLVED' ? 'Đã duyệt báo cáo.' : 'Đã từ chối báo cáo.');
      await this.loadReports();
    } catch (err) {
      button.disabled = false;
      this.#notice('reports-notice', errorText(err));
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

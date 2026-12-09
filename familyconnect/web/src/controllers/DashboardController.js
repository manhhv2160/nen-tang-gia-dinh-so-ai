// Trang tổng quan: lấy số liệu thật từ report-service qua gateway
import { AuthGuard } from '../components/AuthGuard.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { ApiClient } from '../services/ApiClient.js';
import { Labels, Roles } from '../constants/Enums.js';
import { errorText } from '../utils/ErrorText.js';

class DashboardService extends ApiClient {
  families() { return this.get('/families'); }
  stats(familyId) { return this.get('/dashboard/stats', { query: { family_id: familyId } }); }
  activity(familyId, limit = 10) { return this.get('/dashboard/activity', { query: { family_id: familyId, limit } }); }
  familySummary(familyId) { return this.get('/reports/family-summary', { query: { family_id: familyId } }); }
  async lookupNames(ids) {
    const unique = [...new Set(ids.filter(Boolean))].slice(0, 50);
    if (!unique.length) return new Map();
    const list = await this.get('/user-lookup', { query: { ids: unique.join(',') } });
    return new Map(list.map((u) => [String(u.user_id), u.full_name]));
  }
}

const $ = (id) => document.getElementById(id);
const pad = (x) => String(x).padStart(2, '0');
const fmt = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso)
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const ACTIVITY_TEXT = {
  POST_CREATED: 'Đăng bài mới',
  COMMENT_CREATED: 'Bình luận bài đăng',
  EVENT_CREATED: 'Tạo sự kiện',
  RSVP_UPDATED: 'Phản hồi sự kiện',
  HERITAGE_ADDED: 'Thêm tài liệu di sản',
};
const num = (v) => (typeof v === 'number' ? String(v) : '—');

export class DashboardController {
  constructor(api = new DashboardService()) { this.api = api; }

  async init() {
    const user = AuthGuard.require();
    if (!user) return;
    this.user = user;
    this.#configureExportButton();

    if (user.role === Roles.GUEST) {
      this.#notice('Tài khoản Khách cần được quản trị viên xác minh để xem số liệu dòng họ.');
      $('activity-body')?.replaceChildren(this.#row('', 'Chưa có quyền xem hoạt động dòng họ', ''));
      return;
    }

    try {
      const familyIds = await this.#pickFamily();
      this.#configureExportButton(familyIds.exportFamilyId);
      await Promise.allSettled([
        this.#loadStats(familyIds.statsFamilyId),
        this.#loadActivity(familyIds.activityFamilyId),
      ]);
    } catch (err) {
      this.#notice(errorText(err));
      this.#configureExportButton();
      $('activity-body')?.replaceChildren(this.#row('', 'Không tải được hoạt động gần đây', ''));
    }
  }

  #configureExportButton(familyId) {
    const button = $('export-report');
    if (!button) return;
    const allowed = this.user?.isFamilyAdmin() || this.user?.isSystemAdmin();
    button.hidden = !allowed;
    button.disabled = !familyId;
    if (allowed && familyId) {
      button.addEventListener('click', () => this.#exportReport(familyId, button));
    }
  }

  async #exportReport(familyId, button) {
    button.disabled = true;
    try {
      const report = await this.api.familySummary(familyId);
      const rows = [['Nhóm', 'Chỉ số', 'Giá trị'], ['Báo cáo', 'Mã dòng họ', familyId]];
      for (const section of ['genealogy', 'community', 'events', 'heritage']) {
        for (const [key, value] of Object.entries(report[section] ?? {})) {
          rows.push([section, key, typeof value === 'object' && value !== null ? JSON.stringify(value) : value]);
        }
      }
      for (const [index, event] of (report.upcoming_events ?? []).entries()) {
        for (const [key, value] of Object.entries(event)) {
          rows.push([`Sự kiện ${index + 1}`, key, value]);
        }
      }

      const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `familyconnect-report-${familyId}-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      this.#notice('');
    } catch (err) {
      this.#notice(errorText(err));
    } finally {
      button.disabled = false;
    }
  }

  #notice(message) {
    const box = $('dash-notice');
    if (!box) return;
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  /** SYSTEM_ADMIN xem thống kê và hoạt động toàn hệ thống; báo cáo xuất theo dòng họ đầu tiên. */
  async #pickFamily() {
    if (this.user.isSystemAdmin()) {
      try {
        const families = await this.api.families();
        return {
          statsFamilyId: undefined,
          activityFamilyId: undefined,
          exportFamilyId: families[0]?.family_id,
        };
      } catch (err) {
        console.warn('Không thể tải danh sách dòng họ cho chức năng xuất báo cáo:', err);
        return { statsFamilyId: undefined, activityFamilyId: undefined, exportFamilyId: undefined };
      }
    }

    const families = await this.api.families();
    if (!families.length) {
      throw new Error('Tài khoản chưa thuộc dòng họ nào nên chưa có số liệu.');
    }
    const familyId = families[0].family_id;
    return { statsFamilyId: familyId, activityFamilyId: familyId, exportFamilyId: familyId };
  }

  async #loadStats(familyId) {
    try {
      const s = await this.api.stats(familyId);
      if (s.partial) {
        this.#notice(`Một số số liệu chưa có (service lỗi: ${(s.unavailable_services || []).join(', ')}).`);
      }
      const g = s.genealogy;
      $('stat-users').textContent = num(s.users?.total_users);
      $('stat-members').textContent = num(g?.members_count);
      const generations = Object.keys(g?.members_by_generation || {}).map(Number).filter(Number.isFinite);
      $('stat-generations').textContent = g ? String(Math.max(0, ...generations)) : '—';
      $('stat-posts').textContent = num(s.community?.posts_count);
      $('stat-events').textContent = num(s.events?.events_count);
      $('stat-heritage').textContent = num(s.heritage?.heritage_count);
      this.#renderGender(g);
    } catch (err) {
      this.#notice(errorText(err));
    }
  }

  #renderGender(g) {
    const by = g?.members_by_gender || {};
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    for (const key of ['MALE', 'FEMALE', 'OTHER']) {
      const pct = total ? Math.round(((by[key] || 0) / total) * 100) : 0;
      $(`gender-${key}-text`).textContent = `${Labels.Gender[key]} · ${pct}%`;
      $(`gender-${key}-bar`).style.width = `${pct}%`;
    }
  }

  async #loadActivity(familyId) {
    const body = $('activity-body');
    try {
      if (!familyId) {
        if (!this.user.isSystemAdmin()) {
          body.replaceChildren(this.#row('', 'Chọn dòng họ để xem hoạt động gần đây', ''));
          return;
        }
      }
      const list = await this.api.activity(familyId, 10);
      let names = new Map();
      try {
        names = await this.api.lookupNames(list.map((a) => a.user_id));
      } catch (err) {
        console.warn('Không thể tải tên người dùng cho hoạt động gần đây:', err);
      }
      body.replaceChildren();
      if (!list.length) return body.append(this.#row('', 'Chưa có hoạt động nào', ''));
      for (const a of list) {
        const who = names.get(String(a.user_id)) || (a.user_id ? `#${a.user_id}` : 'Hệ thống');
        body.append(this.#row(fmt(a.created_at), who, ACTIVITY_TEXT[a.activity_type] ?? a.activity_type));
      }
      EnumBinder.bindAll(body);
    } catch (err) {
      body.replaceChildren(this.#row('', 'Không tải được hoạt động gần đây', ''));
      this.#notice(errorText(err));
    }
  }

  #row(...cells) {
    const tr = document.createElement('tr');
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c ?? '';
      tr.append(td);
    }
    return tr;
  }
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

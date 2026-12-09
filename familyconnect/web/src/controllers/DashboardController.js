// Trang tổng quan: lấy số liệu thật từ report-service qua gateway
import { AuthGuard } from '../components/AuthGuard.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { ApiClient } from '../services/ApiClient.js';
import { Labels } from '../constants/Enums.js';
import { errorText } from '../utils/ErrorText.js';

class DashboardService extends ApiClient {
  families() { return this.get('/families'); }
  stats(familyId) { return this.get('/dashboard/stats', { query: { family_id: familyId } }); }
  activity(familyId, limit = 10) { return this.get('/dashboard/activity', { query: { family_id: familyId, limit } }); }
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
  constructor() { this.api = new DashboardService(); }

  async init() {
    const user = AuthGuard.require();
    if (!user) return;
    this.user = user;
    try {
      const familyId = await this.#pickFamily();
      await Promise.allSettled([this.#loadStats(familyId), this.#loadActivity(familyId)]);
    } catch (err) {
      this.#notice(errorText(err));
    }
  }

  #notice(message) {
    const box = $('dash-notice');
    if (!box) return;
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  /** SYSTEM_ADMIN: bỏ trống để thống kê toàn hệ thống; người khác lấy dòng họ đầu tiên của mình. */
  async #pickFamily() {
    if (this.user.isSystemAdmin()) return undefined;
    const families = await this.api.families();
    if (!families.length) throw new Error('Tài khoản chưa thuộc dòng họ nào nên chưa có số liệu.');
    return families[0].family_id;
  }

  async #loadStats(familyId) {
    try {
      const s = await this.api.stats(familyId);
      if (s.partial) {
        this.#notice(`Một số số liệu chưa có (service lỗi: ${(s.unavailable_services || []).join(', ')}).`);
      }
      const g = s.genealogy;
      $('stat-users').textContent = num(s.users?.users_count);
      $('stat-members').textContent = num(g?.members_count);
      $('stat-generations').textContent = g ? String(Object.keys(g.members_by_generation || {}).length) : '—';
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
        body.replaceChildren(this.#row('', 'Chọn dòng họ để xem hoạt động gần đây', ''));
        return;
      }
      const list = await this.api.activity(familyId, 10);
      let names = new Map();
      try { names = await this.api.lookupNames(list.map((a) => a.user_id)); } catch { /* chỉ mất tên */ }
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

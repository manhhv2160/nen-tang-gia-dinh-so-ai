import assert from 'node:assert/strict';
import test from 'node:test';
import { EnumBinder } from '../src/components/EnumBinder.js';
import { DashboardController } from '../src/controllers/DashboardController.js';

function installDashboardDom(role) {
  const values = new Map([
    ['fc_token', 'dashboard-test-token'],
    ['fc_user', JSON.stringify({ user_id: 7, role })],
  ]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  };
  const elements = new Map();
  const createdElements = [];
  for (const id of [
    'dash-notice',
    'export-report',
    'stat-users',
    'stat-members',
    'stat-generations',
    'stat-posts',
    'stat-events',
    'stat-heritage',
    'gender-MALE-text',
    'gender-FEMALE-text',
    'gender-OTHER-text',
  ]) {
    elements.set(id, {
      textContent: '',
      hidden: false,
      style: {},
      addEventListener(type, handler) { this[`on${type}`] = handler; },
    });
  }
  for (const key of ['MALE', 'FEMALE', 'OTHER']) {
    elements.set(`gender-${key}-bar`, { style: { width: '0%' } });
  }
  const activityBody = {
    children: [],
    replaceChildren(...children) { this.children = children; },
    append(child) { this.children.push(child); },
  };
  elements.set('activity-body', activityBody);

  const originals = {
    sessionStorage: globalThis.sessionStorage,
    localStorage: globalThis.localStorage,
    location: globalThis.location,
    document: globalThis.document,
    bindAll: EnumBinder.bindAll,
  };
  globalThis.sessionStorage = storage;
  globalThis.localStorage = storage;
  globalThis.location = { replace() { throw new Error('Unexpected redirect'); } };
  globalThis.document = {
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => {
      const element = {
        tag,
        textContent: '',
        children: [],
        append(...children) { this.children.push(...children); },
        addEventListener(type, handler) { this[`on${type}`] = handler; },
        click() { this.clicked = true; },
      };
      createdElements.push(element);
      return element;
    },
  };
  EnumBinder.bindAll = () => {};

  return {
    elements,
    activityBody,
    createdElements,
    restore() {
      globalThis.sessionStorage = originals.sessionStorage;
      globalThis.localStorage = originals.localStorage;
      globalThis.location = originals.location;
      globalThis.document = originals.document;
      EnumBinder.bindAll = originals.bindAll;
    },
  };
}

test('loads scoped dashboard stats and activity and resolves activity user names', async () => {
  const dom = installDashboardDom('FAMILY_MEMBER');
  const calls = [];
  const api = {
    async families() { calls.push(['families']); return [{ family_id: '42' }]; },
    async stats(familyId) {
      calls.push(['stats', familyId]);
      return {
        partial: false,
        genealogy: {
          members_count: 5,
          members_by_generation: { 1: 2, 4: 3 },
          members_by_gender: { MALE: 2, FEMALE: 2, OTHER: 1 },
        },
        community: { posts_count: 8 },
        events: { events_count: 3 },
        heritage: { heritage_count: 6 },
      };
    },
    async activity(familyId, limit) {
      calls.push(['activity', familyId, limit]);
      return [{ user_id: '12', activity_type: 'POST_CREATED', created_at: '2026-12-09T01:02:00Z' }];
    },
    async lookupNames(ids) {
      calls.push(['lookupNames', ids]);
      return new Map([['12', 'Nguyễn Văn A']]);
    },
    async familySummary(familyId) {
      calls.push(['familySummary', familyId]);
      return { genealogy: { members_count: 5 }, upcoming_events: [] };
    },
  };

  try {
    await new DashboardController(api).init();

    assert.deepEqual(calls, [
      ['families'],
      ['stats', '42'],
      ['activity', '42', 10],
      ['lookupNames', ['12']],
    ]);
    assert.equal(dom.elements.get('stat-members').textContent, '5');
    assert.equal(dom.elements.get('stat-generations').textContent, '4');
    assert.equal(dom.elements.get('stat-posts').textContent, '8');
    assert.equal(dom.elements.get('stat-events').textContent, '3');
    assert.equal(dom.elements.get('stat-heritage').textContent, '6');
    const activityCells = dom.activityBody.children[0].children.map((cell) => cell.textContent);
    assert.match(activityCells[0], /:02$/);
    assert.deepEqual(activityCells.slice(1), ['Nguyễn Văn A', 'Đăng bài mới']);
    assert.equal(dom.elements.get('export-report').hidden, true);
  } finally {
    dom.restore();
  }
});

test('uses the global account count for system admins and skips dashboard APIs for guests', async () => {
  const adminDom = installDashboardDom('SYSTEM_ADMIN');
  const calls = [];
  const adminApi = {
    async families() { return [{ family_id: '42' }]; },
    async stats(familyId) {
      calls.push(['stats', familyId]);
      return {
        partial: false,
        users: { total_users: 19 },
        genealogy: { members_count: 0, members_by_generation: {}, members_by_gender: {} },
        community: { posts_count: 0 },
        events: { events_count: 0 },
        heritage: { heritage_count: 0 },
      };
    },
    async activity(familyId) { calls.push(['activity', familyId]); return []; },
    async lookupNames() { return new Map(); },
    async familySummary(familyId) {
      calls.push(['familySummary', familyId]);
      return { genealogy: { members_count: 0 }, upcoming_events: [] };
    },
  };

  try {
    await new DashboardController(adminApi).init();
    assert.equal(adminDom.elements.get('stat-users').textContent, '19', adminDom.elements.get('dash-notice').textContent);
    assert.equal(adminDom.elements.get('export-report').hidden, false);
    assert.deepEqual(calls, [['stats', undefined], ['activity', undefined]]);
    await adminDom.elements.get('export-report').onclick();
    assert.deepEqual(calls.at(-1), ['familySummary', '42']);
    const downloadLink = adminDom.createdElements.find((element) => element.tag === 'a');
    assert.ok(downloadLink.clicked);
    assert.match(downloadLink.download, /^familyconnect-report-42-\d{4}-\d{2}-\d{2}\.csv$/);
  } finally {
    adminDom.restore();
  }

  const guestDom = installDashboardDom('GUEST');
  const guestApi = {
    async families() { throw new Error('Guests must not request member data'); },
  };
  try {
    await new DashboardController(guestApi).init();
    assert.match(guestDom.elements.get('dash-notice').textContent, /cần được quản trị viên xác minh/i);
    assert.equal(guestDom.elements.get('export-report').hidden, true);
    assert.match(guestDom.activityBody.children[0].children[1].textContent, /Chưa có quyền/);
  } finally {
    guestDom.restore();
  }
});

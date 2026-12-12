import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminController } from '../src/controllers/AdminController.js';
import { ApiClient } from '../src/services/ApiClient.js';

class TestElement {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.attributes = {};
    this.handlers = {};
    this.value = '';
    this.textContent = '';
    this.disabled = false;
    this.hidden = false;
  }

  get options() { return this.tagName === 'select' ? this.children : []; }
  append(...elements) {
    this.children.push(...elements);
    if (this.tagName === 'select' && !this.value && this.children.length) {
      this.value = this.children[0].value;
    }
  }
  replaceChildren(...elements) {
    this.children = [...elements];
    if (this.tagName === 'select') this.value = this.children[0]?.value ?? '';
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
}

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

test('paginates audit logs by ten, supports numbered pages, and reads the total count header', async () => {
  const ids = [
    'audit-body',
    'audit-pagination',
    'audit-notice',
    'audit-summary',
    'audit-family-id',
    'audit-action',
    'audit-entity',
    'audit-user',
    'audit-from',
    'audit-to',
  ];
  const elements = new Map(ids.map((id) => [id, new TestElement()]));
  elements.get('audit-family-id').value = '42';
  const originals = {
    document: globalThis.document,
    Node: globalThis.Node,
    fetch: globalThis.fetch,
  };
  globalThis.Node = TestElement;
  globalThis.document = {
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => new TestElement(tag),
    querySelectorAll: () => [],
  };

  const requests = [];
  let logs = Array.from({ length: 91 }, (_, index) => ({
    created_at: '2026-12-11T00:00:00Z',
    user_id: null,
    action: 'LOGIN',
    entity_type: 'USER',
    entity_id: String(index + 1),
    family_id: '42',
  }));
  const controller = new AdminController({
    admin: { async lookupNames() { return new Map(); } },
    report: {
      async auditLogs(filters) {
        requests.push(filters);
        return {
          items: logs.slice(filters.offset, filters.offset + filters.limit),
          total: logs.length,
        };
      },
    },
  });

  try {
    await controller.loadAudit();
    assert.equal(elements.get('audit-body').children.length, 10);
    assert.equal(elements.get('audit-pagination').children.map((el) => el.textContent).join(','), '1,2,3,4,5,…,Sau');
    assert.equal(elements.get('audit-summary').textContent, 'Đang hiển thị 1-10 trên 91 log hệ thống.');
    assert.equal(requests[0].limit, 10);
    assert.equal(requests[0].offset, 0);
    assert.equal(requests[0].family_id, '42');

    await elements.get('audit-pagination').children[1].handlers.click();
    assert.equal(elements.get('audit-body').children.length, 10);
    assert.equal(requests[1].offset, 10);
    assert.equal(elements.get('audit-pagination').children.map((el) => el.textContent).join(','), '1,2,3,4,5,…,Trước,Sau');

    await elements.get('audit-pagination').children[2].handlers.click();
    assert.equal(elements.get('audit-body').children.length, 10);
    assert.equal(requests[2].offset, 20);
    assert.equal(elements.get('audit-pagination').children[2].attributes['aria-current'], 'page');

    while (controller.auditPage < 8) {
      const pagination = elements.get('audit-pagination').children;
      await pagination[pagination.length - 1].handlers.click();
    }
    assert.equal(elements.get('audit-pagination').children.map((el) => el.textContent).join(','), '…,6,7,8,9,10,Trước,Sau');
    await elements.get('audit-pagination').children[5].handlers.click();
    assert.equal(elements.get('audit-body').children.length, 1);
    assert.equal(requests.at(-1).offset, 90);
    assert.equal(elements.get('audit-pagination').children[5].attributes['aria-current'], 'page');

    logs = logs.slice(0, 50);
    await controller.loadAudit(1);
    assert.equal(elements.get('audit-pagination').children.map((el) => el.textContent).join(','), '1,2,3,4,5,Sau');
    await elements.get('audit-pagination').children[4].handlers.click();
    assert.equal(requests.at(-1).offset, 40);

    globalThis.fetch = async () => new Response(JSON.stringify({
      success: true,
      status_code: 200,
      message: 'OK',
      data: [{ audit_id: '1' }],
    }), {
      headers: {
        'Content-Type': 'application/json',
        'X-Total-Count': '23',
      },
    });
    const api = new ApiClient({ baseUrl: 'http://localhost/api/v1', useMocks: false });
    const result = await api.getList('/audit-logs', { query: { limit: 10 } });
    assert.equal(result.items.length, 1);
    assert.equal(result.total, 23);
  } finally {
    globalThis.fetch = originals.fetch;
    globalThis.document = originals.document;
    globalThis.Node = originals.Node;
  }
});

test('family admins can review comment reports without opening system administration', async () => {
  const elements = new Map([
    ['reports-family', new TestElement('select')],
    ['reports-status', new TestElement('select')],
    ['reports-notice', new TestElement()],
    ['reports-list', new TestElement('ul')],
  ]);
  const systemAdminSection = new TestElement('section');
  elements.get('reports-status').value = 'PENDING';

  const originals = {
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
    localStorage: globalThis.localStorage,
    prompt: globalThis.prompt,
  };
  const sessionStorage = new MemoryStorage();
  sessionStorage.setItem('fc_token', 'moderation-test-token');
  sessionStorage.setItem('fc_user', JSON.stringify({ user_id: '10', role: 'FAMILY_ADMIN' }));
  globalThis.sessionStorage = sessionStorage;
  globalThis.localStorage = new MemoryStorage();
  globalThis.prompt = () => 'Đã kiểm tra';
  globalThis.document = {
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => new TestElement(tag),
    querySelectorAll: () => [systemAdminSection],
  };

  const report = {
    report_id: '7',
    comment_id: '4',
    user_id: '8',
    comment_author_id: '9',
    comment_content: 'Bình luận cần kiểm duyệt',
    reason: 'SPAM',
    status: 'PENDING',
    created_at: '2026-12-11T00:00:00Z',
  };
  const requests = [];
  const admin = {
    async families() { return [{ family_id: '2', family_name: 'Gia đình Nguyễn' }]; },
    async commentReports(familyId, status) {
      requests.push({ familyId, status });
      return report.status === 'PENDING' || !status ? [report] : [];
    },
    async lookupNames() {
      return new Map([['8', 'Người báo cáo'], ['9', 'Tác giả']]);
    },
    async resolveCommentReport(reportId, payload) {
      assert.equal(reportId, report.report_id);
      report.status = payload.status;
      report.resolution_note = payload.note;
    },
    async listUsers() { assert.fail('family admin must not load system users'); },
  };

  function findByText(element, text) {
    if (element.textContent.includes(text)) return element;
    for (const child of element.children) {
      const found = findByText(child, text);
      if (found) return found;
    }
    return null;
  }

  try {
    const controller = new AdminController({ admin });
    await controller.init();

    assert.equal(systemAdminSection.hidden, true);
    assert.deepEqual(requests[0], { familyId: '2', status: 'PENDING' });
    assert.ok(findByText(elements.get('reports-list'), 'Bình luận cần kiểm duyệt'));
    assert.ok(findByText(elements.get('reports-list'), 'Người báo cáo báo cáo'));
    assert.equal(findByText(elements.get('reports-list'), 'Xóa bình luận'), null);

    const approve = findByText(elements.get('reports-list'), 'Duyệt');
    await approve.handlers.click();

    assert.equal(report.status, 'RESOLVED');
    assert.equal(report.resolution_note, 'Đã kiểm tra');
    assert.deepEqual(requests[1], { familyId: '2', status: 'PENDING' });
    assert.ok(findByText(elements.get('reports-list'), 'Không có báo cáo nào.'));
  } finally {
    globalThis.document = originals.document;
    globalThis.sessionStorage = originals.sessionStorage;
    globalThis.localStorage = originals.localStorage;
    globalThis.prompt = originals.prompt;
  }
});

test('system admin must confirm restore and sees its completion status', async () => {
  const file = { name: 'familyconnect-backup.fcbak' };
  const input = new TestElement('input');
  input.files = [file];
  input.value = 'familyconnect-backup.fcbak';
  const button = new TestElement('button');
  const notice = new TestElement();
  const elements = new Map([
    ['backup-file', input],
    ['backup-restore', button],
    ['backup-notice', notice],
  ]);
  const originals = { document: globalThis.document, confirm: globalThis.confirm };
  const confirmationMessages = [];
  let restores = 0;
  globalThis.confirm = (message) => {
    confirmationMessages.push(message);
    return confirmationMessages.length > 1;
  };
  globalThis.document = {
    getElementById: (id) => elements.get(id) ?? null,
  };

  try {
    const controller = new AdminController({
      backup: {
        async restore(selectedFile) {
          assert.equal(selectedFile, file);
          restores += 1;
        },
      },
    });

    await controller.restoreBackup();
    assert.equal(restores, 0);
    assert.match(confirmationMessages[0], /thay thế toàn bộ 6 database/);

    await controller.restoreBackup();
    assert.equal(restores, 1);
    assert.equal(input.value, '');
    assert.equal(notice.textContent, 'Đã khôi phục toàn bộ database và ảnh/tệp tải lên.');
  } finally {
    globalThis.document = originals.document;
    globalThis.confirm = originals.confirm;
  }
});

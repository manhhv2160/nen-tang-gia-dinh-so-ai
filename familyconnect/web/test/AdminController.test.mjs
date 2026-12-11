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
  }

  append(...elements) { this.children.push(...elements); }
  replaceChildren(...elements) { this.children = [...elements]; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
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

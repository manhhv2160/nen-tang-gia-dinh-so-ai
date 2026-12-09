import assert from 'node:assert/strict';
import test from 'node:test';

test('guest dashboard does not redirect back to itself or load member reminders', async () => {
  const originalSessionStorage = globalThis.sessionStorage;
  const originalLocalStorage = globalThis.localStorage;
  const originalLocation = globalThis.location;
  const originalDocument = globalThis.document;
  const originalSetInterval = globalThis.setInterval;

  const values = new Map([
    ['fc_token', 'guest-token'],
    ['fc_user', JSON.stringify({ user_id: 7, role: 'GUEST' })],
  ]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  };
  const redirects = [];
  const intervals = [];
  const list = { textContent: '' };

  globalThis.sessionStorage = storage;
  globalThis.localStorage = storage;
  globalThis.location = {
    pathname: '/dashboard.html',
    replace: (url) => redirects.push(url),
  };
  globalThis.document = {
    getElementById: (id) => id === 'upcoming-events' ? list : null,
  };
  globalThis.setInterval = (...args) => intervals.push(args);

  try {
    await import(`../src/controllers/EventReminderController.js?guest-test=${Date.now()}`);

    assert.deepEqual(redirects, []);
    assert.deepEqual(intervals, []);
    assert.equal(list.textContent, 'Nhắc nhở sự kiện chỉ dành cho thành viên dòng họ.');
  } finally {
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.localStorage = originalLocalStorage;
    globalThis.location = originalLocation;
    globalThis.document = originalDocument;
    globalThis.setInterval = originalSetInterval;
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { CommunityService } from '../src/services/CommunityService.js';

test('submits a comment report to the community API with its reason and optional details', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({
      success: true,
      status_code: 201,
      message: 'Comment reported',
      data: { report_id: '8', comment_id: '42', reason: 'SPAM', status: 'PENDING' },
    }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const service = new CommunityService({
      baseUrl: 'http://localhost/api/v1',
      useMocks: false,
    });
    const report = await service.reportComment('42', {
      reason: 'SPAM',
      details: 'Bình luận quảng cáo',
    });

    assert.equal(requests[0].url, 'http://localhost/api/v1/comments/42/reports');
    assert.equal(requests[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(requests[0].options.body), {
      reason: 'SPAM',
      details: 'Bình luận quảng cáo',
    });
    assert.equal(report.status, 'PENDING');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('surfaces an already-reported response so the feed can show its duplicate state', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    status_code: 409,
    message: 'Bạn đã báo cáo bình luận này',
    data: { code: 'CONFLICT' },
  }), {
    status: 409,
    headers: { 'Content-Type': 'application/json' },
  });

  try {
    const service = new CommunityService({
      baseUrl: 'http://localhost/api/v1',
      useMocks: false,
    });
    await assert.rejects(
      service.reportComment('42', { reason: 'SPAM' }),
      (error) => error.statusCode === 409,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

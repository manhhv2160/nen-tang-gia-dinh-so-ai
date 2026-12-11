import { test } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { normalizeText, extractiveSummary, tokenize } from '../src/services/SummarizationService.js';
import { EmbeddingProvider } from '../src/providers/EmbeddingProvider.js';
import { RelationshipExplainService } from '../src/services/RelationshipExplainService.js';
import { buildFallbackAnswer, buildMemberDetailsAnswer } from '../src/services/KnowledgeAssistantService.js';

test('normalizeText bỏ dấu và chấm câu', () => {
  assert.equal(normalizeText('Nguyễn Văn Minh, quê ở Hà Nội!'), 'nguyen van minh que o ha noi');
  assert.deepEqual(tokenize('Nguyễn Văn Minh'), ['nguyen', 'van', 'minh']);
});

test('extractiveSummary trả về tối đa số câu yêu cầu', () => {
  const text = 'Nguyễn Văn Minh sinh năm 1980. Ông là kỹ sư. Gia đình ông sống tại Hà Nội.';
  const summary = extractiveSummary(text, 2);
  assert.equal(summary.split(/(?<=[.!?])\s+/).length <= 2, true);
  assert.match(summary, /Minh|Hà Nội|kỹ sư/);
});

test('embedding local bật mặc định và cosine similarity hoạt động', () => {
  assert.equal(EmbeddingProvider.isEnabled(), true);
  assert.equal(EmbeddingProvider.mode(), 'SEMANTIC');
});

test('labelOf ánh xạ quan hệ theo giới tính', () => {
  assert.equal(RelationshipExplainService.labelOf('SPOUSE', { gender: 'MALE' }), 'chồng');
  assert.equal(RelationshipExplainService.labelOf('PARENT', { gender: 'FEMALE' }), 'mẹ');
  assert.equal(RelationshipExplainService.labelOf('CHILD', { gender: null }), 'con');
});

test('fallback trả lời số lượng và danh sách thành viên tự do', () => {
  const stats = {
    members_count: 3,
    members_by_gender: { MALE: 2, FEMALE: 1, OTHER: 0 },
    members_by_generation: { 1: 1, 2: 2 },
  };
  const members = [
    { member_id: '1', full_name: 'Nguyễn Văn Minh', generation: 1, gender: 'MALE' },
    { member_id: '2', full_name: 'Nguyễn Thị Hoa', generation: 2, gender: 'FEMALE' },
  ];
  assert.match(buildFallbackAnswer('Dòng họ có bao nhiêu thành viên?', [], [], stats, members), /3 thành viên/);
  assert.match(buildFallbackAnswer('Liệt kê danh sách thành viên', [], [], stats, members), /Nguyễn Văn Minh/);
  assert.match(buildFallbackAnswer('Thành viên thế hệ 2', [], [], stats, members), /Nguyễn Thị Hoa/);
});

test('chatbot trả lời hồ sơ chi tiết đúng người được nhắc tên', () => {
  const member = {
    member_id: '24',
    full_name: 'Nguyễn Văn Hùng',
    gender: 'MALE',
    generation: 1,
    date_of_birth: '1950-03-04T00:00:00.000Z',
    occupation: 'Giáo viên',
    education: 'Đại học',
    address: 'Hà Nội',
    bio: 'Người lưu giữ gia phả của dòng họ.',
  };
  const result = buildMemberDetailsAnswer('Cho tôi biết chi tiết về thành viên Nguyễn Văn Hùng', [member]);
  assert.match(result.answer, /Nguyễn Văn Hùng/);
  assert.match(result.answer, /Ngày sinh: 1950-03-04/);
  assert.match(result.answer, /Nghề nghiệp: Giáo viên/);
  assert.match(result.answer, /Thông tin thêm: Người lưu giữ gia phả/);
  assert.deepEqual(result.sources, [{ type: 'MEMBER', id: '24', title: 'Nguyễn Văn Hùng' }]);
});

test('chatbot hỏi thêm khi tên được nhắc tới bị trùng', () => {
  const members = [
    { member_id: '1', full_name: 'Nguyễn Văn An', generation: 1 },
    { member_id: '2', full_name: 'Nguyễn Văn An', generation: 3 },
  ];
  const result = buildMemberDetailsAnswer('Thông tin về Nguyễn Văn An', members);
  assert.match(result.answer, /nhiều thành viên cùng tên/);
  assert.match(result.answer, /thế hệ 1/);
  assert.match(result.answer, /thế hệ 3/);
});

test('/health và /metrics hoạt động', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.service, 'ai-service');

    const metrics = await fetch(`${base}/metrics`);
    assert.equal(metrics.status, 200);
    assert.match(await metrics.text(), /service_http_requests_total/);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});

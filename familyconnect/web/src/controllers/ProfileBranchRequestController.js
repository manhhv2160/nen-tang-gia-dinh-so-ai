import { AuthGuard } from '../components/AuthGuard.js';
import { BranchRequestService } from '../services/BranchRequestService.js';
import { AuthService } from '../services/AuthService.js';
import { StorageHelper } from '../utils/StorageHelper.js';
const auth = new AuthService();
const $ = id => document.getElementById(id);
const service = new BranchRequestService();
const user = AuthGuard.require();
let catalog = [], pending = false, busy = false, ready = false;
function notice(message, error = false) { $('join-notice').textContent = message; $('join-notice').classList.toggle('error', error); }
function option(value, text) { const el = document.createElement('option'); el.value = value; el.textContent = text; return el; }
function buttons() {
  $('join-family').disabled = !ready || pending || busy;
  $('join-branch').disabled = !ready || pending || busy || !$('join-family').value;
  $('join-submit').disabled = !ready || pending || busy || !$('join-branch').value;
}
function branches() {
  $('join-branch').replaceChildren(option('', 'Chọn nhánh'));
  for (const b of catalog.filter(b => String(b.family_id) === $('join-family').value && !b.already_member)) $('join-branch').append(option(b.branch_id, b.branch_name));
  buttons();
}
function history(rows) {
  pending = rows.some(r => r.status === 'PENDING');
  const body = $('join-history'); body.replaceChildren();
  const labels = {PENDING:'Chờ duyệt',APPROVED:'Đã chấp thuận',REJECTED:'Đã từ chối'};
  for (const r of rows) {
    const tr = document.createElement('tr');
    const status = r.status === 'APPROVED' ? (r.role_synced_at ? (StorageHelper.getRole() === 'GUEST' ? 'Đã chấp thuận — đang cập nhật phiên' : 'Đã chấp thuận') : 'Đã chấp thuận — đang chờ đồng bộ quyền') : labels[r.status];
    for (const value of [`${r.family_name} / ${r.branch_name}`,status,r.review_note || '—']) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
    body.append(tr);
  }
  if (!rows.length) { const tr = body.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.textContent = 'Chưa gửi yêu cầu.'; }
}
async function refresh() {
  ready = false; buttons(); $('join-refresh').disabled = true;
  try {
    const [items, requests] = await Promise.all([service.catalog(),service.mine()]);
    catalog = items;
    if (requests.some(r => r.status === 'APPROVED' && r.role_synced_at) && StorageHelper.getRole() === 'GUEST') {
      try { await auth.refreshRole(); } catch { /* keep request history usable; retry later */ }
    }
    history(requests);
    const select = $('join-family'); const selected = select.value;
    select.replaceChildren(option('', 'Chọn dòng họ'));
    const families = new Map(catalog.filter(b => !b.already_member).map(b => [String(b.family_id),b.family_name]));
    for (const [id,name] of families) select.append(option(id,name));
    if (families.has(selected)) select.value = selected;
    ready = true; branches();
    notice(pending ? 'Bạn đang có yêu cầu chờ duyệt.' : families.size ? '' : 'Không có nhánh gia phả mới để đăng ký.');
  } catch (e) { notice(e.message, true); }
  finally { $('join-refresh').disabled = false; buttons(); }
}
if (user) {
  $('branch-join-card').hidden = false;
  $('join-family').addEventListener('change', branches);
  $('join-branch').addEventListener('change', buttons);
  $('join-refresh').addEventListener('click', refresh);
  document.addEventListener('session-role-changed', () => { if (ready && !busy) refresh(); });
  $('join-form').addEventListener('submit', async event => {
    event.preventDefault(); if (!ready || pending || busy || !$('join-branch').value) return;
    busy = true; buttons(); $('join-refresh').disabled = true;
    try { await service.submit($('join-branch').value,$('join-note').value.trim()); $('join-note').value = ''; await refresh(); }
    catch (e) { notice(e.message,true); }
    finally { busy = false; $('join-refresh').disabled = false; buttons(); }
  });
  refresh();
}

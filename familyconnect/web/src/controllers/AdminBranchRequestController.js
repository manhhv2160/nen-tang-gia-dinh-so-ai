import { AuthGuard } from '../components/AuthGuard.js';
import { BranchRequestService } from '../services/BranchRequestService.js';
const $ = id => document.getElementById(id);
const user = AuthGuard.require('FAMILY_ADMIN');
const service = new BranchRequestService();
let active = null, revision = 0, reviewing = false;
function message(id,text,error=false) { $(id).textContent=text; $(id).classList.toggle('error',error); }
function button(text,click) { const b=document.createElement('button'); b.type='button'; b.className='btn secondary small'; b.textContent=text; b.addEventListener('click',click); return b; }
function option(value,text) { const o=document.createElement('option'); o.value=value; o.textContent=text; return o; }
async function load() {
  const version=++revision, family=$('family').value; const body=$('review-body'); body.replaceChildren();
  if (!family) return;
  try {
    const rows=await service.list(family); if(version!==revision) return;
    message('review-notice','');
    for(const r of rows) {
      const tr=document.createElement('tr');
      for(const v of [`${r.applicant_name} (ID ${r.user_id})`,r.branch_name,r.note||'—']) {const td=document.createElement('td');td.textContent=v;tr.append(td);}
      const td=document.createElement('td');
      td.append(r.status==='PENDING'?button('Xét duyệt',()=>open(r)):button('Đồng bộ quyền lại',async e=>{
        e.currentTarget.disabled=true;
        try {const updated=await service.syncRole(r.request_id);await load();message('review-notice',updated.role_synced_at?'Đã đồng bộ quyền.':'Chưa đồng bộ được quyền, hãy thử lại.',!updated.role_synced_at);}
        catch(err){message('review-notice',err.message,true);}finally{e.target.disabled=false;}
      }));tr.append(td);body.append(tr);
    }
    if(!rows.length){const td=body.insertRow().insertCell();td.colSpan=4;td.textContent='Không có yêu cầu chờ xử lý.';}
  }catch(e){if(version===revision)message('review-notice',e.message,true);}
}
async function open(r){
  if(reviewing)return; active=r; $('review-applicant').textContent=`${r.applicant_name} — ${r.branch_name}`;
  $('review-note').value=''; message('review-error','');
  $('review-member').replaceChildren(option('','Chọn hồ sơ hoặc tạo mới'));
  $('review-approve').disabled=true; $('review-dialog').showModal();
  try {const rows=await service.candidates(r.request_id);if(active!==r)return;
    for(const m of rows)$('review-member').append(option(m.member_id,`${m.full_name} (ID ${m.member_id}${m.generation?' — đời '+m.generation:''}${m.date_of_birth?' — '+String(m.date_of_birth).slice(0,10):''})`));
    $('review-member').append(option('new','Tạo hồ sơ thành viên mới (nếu chưa có)')); $('review-approve').disabled=false;
  }catch(e){message('review-error',e.message,true);}
}
async function review(decision){
  if(!active||reviewing)return;
  const selected=$('review-member').value, note=$('review-note').value.trim();
  if(decision==='APPROVED'&&!selected)return message('review-error','Hãy chọn hồ sơ hoặc tạo mới.',true);
  if(decision==='REJECTED'&&!note)return message('review-error','Hãy nhập lý do từ chối.',true);
  reviewing=true; $('review-approve').disabled=$('review-reject').disabled=$('review-close').disabled=true;
  try {const result=await service.review(active.request_id,{decision,review_note:note,...(decision==='APPROVED'?(selected==='new'?{create_member:true}:{member_id:selected}):{})});
    $('review-dialog').close(); await load(); message('review-notice',decision==='REJECTED'?'Đã từ chối yêu cầu.':result.role_synced_at?'Đã chấp thuận và đồng bộ quyền.':'Đã chấp thuận; cần đồng bộ quyền lại.',decision==='APPROVED'&&!result.role_synced_at);
  }catch(e){message('review-error',e.message,true);}
  finally{reviewing=false;$('review-approve').disabled=$('review-reject').disabled=$('review-close').disabled=false;}
}
if(user){
  $('branch-review-card').hidden=false;
  $('review-refresh').addEventListener('click',load);
  document.addEventListener('family-selection-changed',load);
  $('review-approve').addEventListener('click',()=>review('APPROVED'));
  $('review-reject').addEventListener('click',()=>review('REJECTED'));
  $('review-close').addEventListener('click',()=>{active=null;$('review-dialog').close();});
  $('review-dialog').addEventListener('cancel',e=>{if(reviewing)e.preventDefault();else active=null;});
  $('review-form').addEventListener('submit',e=>e.preventDefault());
  if($('family').value)load();
}

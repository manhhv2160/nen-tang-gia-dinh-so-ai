import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import pool from '../src/config/database.js';
import app from '../src/app.js';

// HTTP integration with simulated database and Auth service; no external services needed.
let request, member, role = 'GUEST', failPromotion = false, server, base;
const fetchOriginal = globalThis.fetch;
const queryOriginal = pool.query;
const connectOriginal = pool.connect;
const branch = {branch_id:'2',family_id:'1',branch_name:'Chi 2',family_name:'Họ Nguyễn'};
const result = rows => ({rows,rowCount:rows.length});
const joined = () => ({...request,...branch});
async function query(sql, v=[]) {
  const s=sql.replace(/\s+/g,' ').trim();
  if (['BEGIN','COMMIT','ROLLBACK'].includes(s)) return result([]);
  if (s.startsWith('SELECT b.branch_id')) return result([{...branch,already_member:!!member}]);
  if (s.startsWith('SELECT * FROM branch')) return result(v[0]==='2'?[branch]:[]);
  if (s.startsWith('SELECT 1 FROM member WHERE user_id')) return result(v[0]==='11'?[{}]:[]);
  if (s.startsWith('SELECT 1 FROM member WHERE family_id')) return result(member?[{}]:[]);
  if (s.startsWith('SELECT 1 FROM member WHERE member_id')) return result(member?[{}]:[]);
  if (s.startsWith('INSERT INTO branch_join_request')) {
    if(request?.status==='PENDING') throw Object.assign(new Error('duplicate'),{code:'23505'});
    request={request_id:'3',user_id:v[0],branch_id:v[1],applicant_name:v[2],note:v[3],status:'PENDING',role_synced_at:null};
    return result([{...request}]);
  }
  if (s.startsWith('SELECT r.*')) {
    if (!request) return result([]);
    if (s.includes('WHERE r.user_id=')) return result(v[0]===request.user_id?[joined()]:[]);
    if (s.includes('WHERE r.request_id=')) return result(v[0]===request.request_id?[joined()]:[]);
    return result(v[0]===branch.family_id?[joined()]:[]);
  }
  if (s.startsWith('SELECT member_id, full_name')) return result([{member_id:'40',full_name:'Nguyễn A'}]);
  if (s.startsWith('UPDATE member SET user_id')) {
    if(v[1]!=='40'||v[2]!=='1'||v[3]!=='2'||member) return result([]);
    member={member_id:'40',user_id:v[0],is_verified:true}; return result([member]);
  }
  if (s.startsWith('INSERT INTO member')) {member={member_id:'41',user_id:v[2],is_verified:true};return result([member]);}
  if (s.startsWith('UPDATE branch_join_request SET status')) {Object.assign(request,{status:v[0],member_id:v[1],reviewed_by:v[2],review_note:v[3]});return result([{...request}]);}
  if (s.startsWith('UPDATE branch_join_request SET role_synced_at')) {request.role_synced_at='now';return result([{...request}]);}
  throw Error('Unexpected SQL: '+s);
}
before(async()=>{
  pool.query=query; pool.connect=async()=>({query,release(){}});
  globalThis.fetch=async(input,options)=>{
    const path=new URL(String(input)).pathname;
    if(path==='/internal/audit')return new Response('',{status:200});
    if(path.startsWith('/internal/users/')){
      if(path.endsWith('/role')){if(failPromotion)throw Error('offline');role='FAMILY_MEMBER';}
      return Response.json({success:true,data:{user_id:'10',full_name:'Nguyễn A',role}});
    }
    return fetchOriginal(input,options);
  };
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${server.address().port}/api/branch-requests`;
});
after(async()=>{globalThis.fetch=fetchOriginal;pool.query=queryOriginal;pool.connect=connectOriginal;await new Promise(resolve=>server.close(resolve));await pool.end();});
async function api(path='',method='GET',body,id='10',userRole='GUEST'){
  const headers={'content-type':'application/json'};
  if(id){headers['x-user-id']=id;headers['x-user-role']=userRole;}
  const res=await fetchOriginal(base+path,{method,headers,body:body?JSON.stringify(body):undefined});
  return {status:res.status,data:(await res.json()).data};
}
test('authenticated user can choose a branch and submit only one pending request; user ID cannot be spoofed',async()=>{
  assert.equal((await api('/catalog','GET',null,null)).status,401);
  assert.equal((await api('/catalog')).data[0].branch_id,'2');
  assert.equal((await api('','POST',{branch_id:'999'})).status,404);
  const r=await api('','POST',{branch_id:'2',note:'Con cháu',user_id:'999'});assert.equal(r.status,201);assert.equal(r.data.user_id,'10');
  assert.equal((await api('','POST',{branch_id:'2'})).status,409);
  assert.equal((await api('/mine','GET',null,'99')).data.length,0);
  assert.equal((await api('/mine')).data[0].status,'PENDING');
});
test('only scoped administrators can review; rejection requires a reason and permits resubmission',async()=>{
  assert.equal((await api('/?family_id=1')).status,403);
  assert.equal((await api('/3/review','POST',{decision:'APPROVED',create_member:true},'99','FAMILY_ADMIN')).status,403);
  assert.equal((await api('/3/review','POST',{decision:'REJECTED'},'11','FAMILY_ADMIN')).status,400);
  assert.equal((await api('/3/review','POST',{decision:'REJECTED',review_note:'Thiếu thông tin'},'11','FAMILY_ADMIN')).data.status,'REJECTED');
  assert.equal(member,undefined);assert.equal(role,'GUEST');
  assert.equal((await api('','POST',{branch_id:'2'})).status,201);
});
test('approval links selected existing member; Auth failure is retryable; duplicate approval fails',async()=>{
  assert.equal((await api('/3/candidates','GET',null,'11','FAMILY_ADMIN')).data[0].member_id,'40');
  assert.equal((await api('/3/review','POST',{decision:'APPROVED',member_id:'999'},'11','FAMILY_ADMIN')).status,409);
  failPromotion=true;
  const r=await api('/3/review','POST',{decision:'APPROVED',member_id:'40'},'11','FAMILY_ADMIN');
  assert.equal(r.status,200);assert.equal(r.data.status,'APPROVED');assert.equal(r.data.role_synced_at,null);assert.equal(member.user_id,'10');assert.equal(member.is_verified,true);
  assert.equal((await api('/3/review','POST',{decision:'APPROVED',create_member:true},'11','FAMILY_ADMIN')).status,409);
  failPromotion=false;
  assert.ok((await api('/3/sync-role','POST',{},'11','FAMILY_ADMIN')).data.role_synced_at);assert.equal(role,'FAMILY_MEMBER');
  assert.equal((await api('','POST',{branch_id:'2'})).status,409);
});
test('administrator can explicitly create a new member when none exists',async()=>{
  request=undefined;member=undefined;role='GUEST';
  assert.equal((await api('','POST',{branch_id:'2'})).status,201);
  const r=await api('/3/review','POST',{decision:'APPROVED',create_member:true},'11','FAMILY_ADMIN');
  assert.equal(r.status,200);assert.equal(r.data.member_id,'41');assert.equal(role,'FAMILY_MEMBER');
});

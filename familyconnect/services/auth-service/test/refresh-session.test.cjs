const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const pool = require('../src/config/db');
const controller = require('../src/controllers/AuthController');
const secret = process.env.JWT_SECRET || 'my_secret_key';
const originalFind = User.findById;
const originalQuery = pool.query;
let role = 'FAMILY_MEMBER';
User.findById = async id => String(id) === '10' ? { user_id: '10', email: 'member@example.test', role } : null;
const expiry = Math.floor(Date.now()/1000)+900;
const token = jwt.sign({sub:'10',role:'GUEST',exp:expiry},secret);
async function refresh(t, body={}) {
  const res = {statusCode:200, status(n){this.statusCode=n;return this;},set(){return this;},json(data){this.body=data;return this;}};
  await controller.refreshSession({headers:{authorization:`Bearer ${t}`},body},res);
  return res;
}
after(async()=>{User.findById=originalFind;pool.query=originalQuery;await pool.end();});
test('approved guest receives a signed member token with unchanged expiry; ignores requested role and user ID',async()=>{
  const r=await refresh(token,{role:'SYSTEM_ADMIN',user_id:'99'});
  assert.equal(r.statusCode,200);
  const claims=jwt.verify(r.body.data.token,secret);
  assert.equal(claims.role,'FAMILY_MEMBER');assert.equal(claims.sub,'10');assert.equal(claims.exp,expiry);
});
test('unapproved guest cannot self-promote through refresh',async()=>{
  role='GUEST';const r=await refresh(token,{role:'FAMILY_MEMBER'});
  assert.equal(jwt.verify(r.body.data.token,secret).role,'GUEST');
});
test('expired and forged tokens are rejected',async()=>{
  assert.equal((await refresh(jwt.sign({sub:'10',exp:expiry-1800},secret))).statusCode,401);
  assert.equal((await refresh(jwt.sign({sub:'10',exp:expiry},'different-key'))).statusCode,401);
});
test('promotion uses a conditional atomic update; existing admin role is kept',async()=>{
  role='SYSTEM_ADMIN';pool.query=async(sql,values)=>{assert.match(sql,/WHERE user_id = \$1 AND role = 'GUEST'/);assert.deepEqual(values,['10']);return {rows:[]};};
  assert.equal((await User.promoteToFamilyMember('10')).role,'SYSTEM_ADMIN');
});

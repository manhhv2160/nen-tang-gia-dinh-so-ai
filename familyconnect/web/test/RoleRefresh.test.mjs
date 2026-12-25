import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthService } from '../src/services/AuthService.js';
import { StorageHelper } from '../src/utils/StorageHelper.js';
const tokenFor = role => `x.${Buffer.from(JSON.stringify({role,exp:Math.floor(Date.now()/1000)+900})).toString('base64url')}.x`;
function store(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
function setup(remember=false){globalThis.sessionStorage=store();globalThis.localStorage=store();StorageHelper.setSession({token:tokenFor('GUEST'),user:{user_id:'10',role:'GUEST'}},remember);}
test('refresh uses server-issued token and preserves remembered storage',async()=>{
  setup(true);const a=new AuthService({useMocks:false});a.me=async()=>({user_id:'10',role:'FAMILY_MEMBER'});a.post=async(path,body)=>{assert.equal(path,'/auth/refresh-session');assert.deepEqual(body,{});return {token:tokenFor('FAMILY_MEMBER'),user:{user_id:'10',role:'FAMILY_MEMBER'}};};
  assert.equal(await a.refreshRole(),true);assert.equal(StorageHelper.getRole(),'FAMILY_MEMBER');assert.equal(StorageHelper.getTokenPayload().role,'FAMILY_MEMBER');assert.ok(localStorage.getItem('fc_token'));assert.equal(sessionStorage.getItem('fc_token'),null);
});
test('guest without approval does not request new token',async()=>{
  setup();const a=new AuthService({useMocks:false});a.me=async()=>({user_id:'10',role:'GUEST'});a.post=async()=>{throw Error('should not be called');};assert.equal(await a.refreshRole(),false);
});
test('in-flight refresh cannot restore a logged-out session',async()=>{
  setup();const a=new AuthService({useMocks:false});a.me=async()=>({user_id:'10',role:'FAMILY_MEMBER'});a.post=async()=>{StorageHelper.clear();return {token:tokenFor('FAMILY_MEMBER'),user:{user_id:'10',role:'FAMILY_MEMBER'}};};assert.equal(await a.refreshRole(),false);assert.equal(StorageHelper.getToken(),null);
});

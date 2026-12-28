import { getStore } from '@netlify/blobs';
import { ident,publicUser,canManage,canManageTarget,findUser,response,sameOrigin,validCode,setCode,verifyCode,makeSession,getSession,endSession,clearCookie,cleanTabs,ensureAccounts,ACCOUNTS_KEY } from '../lib/access.mjs';
const fail=(error,status)=>response({error},status);
const getState=store=>store.getWithMetadata(ACCOUNTS_KEY,{type:'json'});
const saveCAS=(store,blob)=>store.setJSON(ACCOUNTS_KEY,blob.data,{onlyIfMatch:blob.etag});
export function authHandler(store){return async req=>{
 if(!sameOrigin(req))return fail('origin_denied',403);
 if(req.method==='GET'){
  try{await ensureAccounts(store)}catch{return fail('migration_busy',503)}
  const b=await getState(store),u=b&&await getSession(store,req,b.data);
  return u?response({user:publicUser(u)}):fail('unauthorized',401);
 }
 if(req.method!=='POST')return fail('method_not_allowed',405);
 let body;try{body=await req.json()}catch{return fail('invalid_json',400)}
 if(!body||typeof body!=='object')return fail('invalid_json',400);
 const a=body.action;
 if(a==='logout'){await endSession(store,req);return response({ok:true},200,{'Set-Cookie':clearCookie()})}
 try{await ensureAccounts(store)}catch{return fail('migration_busy',503)}
 for(let attempt=0;attempt<5;attempt++){
  const b=await getState(store);if(!b||!Array.isArray(b.data?.us))return fail('state_unavailable',503);
  const state=b.data;
  if(a==='login'){
   if(!ident(body.pseudo)||typeof body.code!=='string')return fail('invalid_credentials',401);
   const u=findUser(state,body.pseudo);if(!verifyCode(u,body.code))return fail('invalid_credentials',401);
   if(!u.codeHash){setCode(u,body.code);const r=await saveCAS(store,b);if(!r.modified)continue;}
   await endSession(store,req);
   return response({user:publicUser(u)},200,{'Set-Cookie':await makeSession(store,u)});
  }
  const actor=await getSession(store,req,state);if(!actor)return fail('unauthorized',401);
  if(a==='password'){
   if(!actor.must&&!verifyCode(actor,body.current))return fail('invalid_credentials',401);
   if(!validCode(body.code)||verifyCode(actor,body.code))return fail('invalid_code',400);
   setCode(actor,body.code);actor.must=false;
   if(!(await saveCAS(store,b)).modified)continue;
   await endSession(store,req);
   return response({user:publicUser(actor)},200,{'Set-Cookie':await makeSession(store,actor)});
  }
  if(!canManage(actor))return fail('forbidden',403);
  if(!ident(body.pseudo)||typeof body.pseudo!=='string'||body.pseudo.trim().length>80)return fail('invalid_pseudo',400);
  if(ident(body.pseudo)==='admin')return fail('forbidden',403);
  const target=findUser(state,body.pseudo);
  if(target&&!canManageTarget(actor,target))return fail('forbidden',403);
  if(a==='grant'){
   const rang=body.rang,tabs=cleanTabs(body.tabs);
   if(!Number.isInteger(rang)||rang<(actor.sup?1:2)||rang>8||!tabs||!tabs.length)return fail('invalid_access',400);
   if(target){if(body.code!=null&&body.code!=='')return fail('use_reset',400);target.rang=rang;target.tabs=tabs;}
   else{if(!validCode(body.code))return fail('invalid_code',400);const u={pseudo:body.pseudo.trim(),rang,tabs,sup:false,must:true};setCode(u,body.code);state.us.push(u);}
  }else if(a==='revoke'){
   if(!target)return fail('not_found',404);
   state.us=state.us.filter(u=>u!==target);
  }else if(a==='reset'){
   if(!actor.sup||!target)return fail('forbidden',403);
   if(!validCode(body.code)||verifyCode(target,body.code))return fail('invalid_code',400);
   setCode(target,body.code);target.must=true;
  }else return fail('invalid_action',400);
  if(!(await saveCAS(store,b)).modified)continue;
  return response({ok:true});
 }
 return fail('revision_conflict',409);
}}
export default req=>authHandler(getStore({name:'konoha',consistency:'strong'}))(req);

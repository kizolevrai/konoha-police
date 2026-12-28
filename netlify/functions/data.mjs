import { getStore } from '@netlify/blobs';
import { isDeepStrictEqual } from 'node:util';
import { getSession,visibleUsers,response,sameOrigin,ensureAccounts,ACCOUNTS_KEY } from '../lib/access.mjs';
export function handler(store){return async req=>{
 if(!sameOrigin(req))return response({error:'origin_denied'},403);
 if(req.method!=='GET'&&req.method!=='POST')return response({error:'method_not_allowed'},405);
 try{await ensureAccounts(store)}catch{return response({error:'migration_busy'},503)}
 const accounts=await store.getWithMetadata(ACCOUNTS_KEY,{type:'json'});
 const blob=await store.getWithMetadata('state',{type:'json'});
 if(!blob||!accounts||!Array.isArray(accounts.data?.us))return response({error:'unauthorized'},401);
 const actor=await getSession(store,req,accounts.data);
 if(!actor)return response({error:'unauthorized'},401);
 if(actor.must)return response({error:'password_required'},403);
 const version=blob.etag+'|'+accounts.etag, revision={'X-Konoha-Revision':version};
 const us=visibleUsers(accounts.data,actor);
 if(req.method==='GET')return response({...blob.data,us},200,revision);
 const expected=req.headers.get('X-Konoha-Revision');
 if(!expected)return response({error:'reload_required'},428);
 if(expected!==version)return response({error:'revision_conflict'},409);
 let state;try{state=await req.json()}catch{return response({error:'invalid_json'},400)}
 if(!state||!Array.isArray(state.ag)||!Array.isArray(state.us)||!Array.isArray(state.logs)||!Array.isArray(state.dr))return response({error:'invalid_state'},400);
 if(!isDeepStrictEqual(state.us,us))return response({error:'access_mutation_forbidden'},403);
 const result=await store.setJSON('state',{...state,us:[]},{onlyIfMatch:blob.etag});
 if(!result.modified)return response({error:'revision_conflict'},409);
 return response({ok:true},200,{'X-Konoha-Revision':result.etag+'|'+accounts.etag});
}}
export default req=>handler(getStore({name:'konoha',consistency:'strong'}))(req);

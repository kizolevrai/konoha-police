import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
const TAB_KEYS=['dash','rec','mon','prim','cer','logs','acc'];
const COOKIE='konoha_session', MAX_AGE=7*24*60*60;
const digest=v=>createHash('sha256').update(String(v)).digest('hex');
export const ident=v=>typeof v==='string'?v.trim().toLowerCase():'';
export const publicUser=u=>({pseudo:u.pseudo,rang:u.rang,sup:!!u.sup,must:!!u.must,tabs:Array.isArray(u.tabs)?u.tabs.filter(t=>TAB_KEYS.includes(t)):[]});
export const canManage=u=>!!u&&!u.must&&(u.sup||u.rang===1);
export const canManageTarget=(u,t)=>canManage(u)&&!!t&&!t.sup&&ident(t.pseudo)!=='admin'&&ident(u.pseudo)!==ident(t.pseudo)&&(u.sup||(Number.isInteger(t.rang)&&t.rang>1));
export const visibleUsers=(state,u)=>state.us.filter(t=>ident(t.pseudo)===ident(u.pseudo)||canManageTarget(u,t)).map(publicUser);
export const project=(state,u)=>({...state,us:visibleUsers(state,u)});
export const findUser=(state,p)=>state?.us?.find(u=>ident(u.pseudo)===ident(p));
export const response=(value,status=200,extra={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...extra}});
export const sameOrigin=req=>{const origin=req.headers.get('Origin');return !origin||origin===new URL(req.url).origin};
export const validCode=c=>typeof c==='string'&&c.length>=4&&c.length<=256;
export function hashCode(c){const salt=randomBytes(16).toString('hex');return `scrypt$${salt}$${scryptSync(c,salt,64).toString('hex')}`;}
export function setCode(u,c){u.codeHash=hashCode(c);delete u.code;}
export function verifyCode(u,c){if(!u||typeof c!=='string'||c.length>256)return false;try{if(u.codeHash){const [alg,salt,h]=u.codeHash.split('$');if(alg!=='scrypt'||!/^([a-f0-9]{32})$/.test(salt)||!/^([a-f0-9]{128})$/.test(h))return false;return timingSafeEqual(Buffer.from(h,'hex'),scryptSync(c,salt,64));}if(typeof u.code!=='string')return false;return timingSafeEqual(Buffer.from(digest(u.code),'hex'),Buffer.from(digest(c),'hex'));}catch{return false;}}
const credential=u=>digest(u.codeHash||u.code||'');
const cookie=t=>`${COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`;
export const clearCookie=()=>`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
function token(req){const match=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)konoha_session=([a-f0-9]{64})(?:;|$)/);return match?.[1]||null;}
const sessionKey=t=>'session:'+digest(t);
export async function makeSession(store,u){const t=randomBytes(32).toString('hex');const r=await store.setJSON(sessionKey(t),{pseudo:u.pseudo,cred:credential(u),expires:Date.now()+MAX_AGE*1000},{onlyIfNew:true});if(!r.modified)throw Error('session');return cookie(t);}
export async function getSession(store,req,state){const t=token(req);if(!t)return null;const b=await store.getWithMetadata(sessionKey(t),{type:'json'}),s=b?.data;if(!s||!Number.isFinite(s.expires)||s.expires<=Date.now())return null;const u=findUser(state,s.pseudo);return u&&credential(u)===s.cred?u:null;}
export async function endSession(store,req){const t=token(req);if(t){const key=sessionKey(t);if(typeof store.delete==='function')await store.delete(key);else{const b=await store.getWithMetadata(key,{type:'json'});if(b)await store.setJSON(key,{expires:0},{onlyIfMatch:b.etag});}}}
export const cleanTabs=t=>Array.isArray(t)?[...new Set(t.filter(x=>TAB_KEYS.includes(x)&&x!=='acc'&&x!=='cer'))]:null;

// Only this new API knows the protected key. Old deploys only read/write "state".
// Copy and hash all accounts first, then CAS-scrub the old shared blob, preserving every other field.
export const ACCOUNTS_KEY='access-v1';
export async function ensureAccounts(store){
 let accounts=await store.getWithMetadata(ACCOUNTS_KEY,{type:'json'});
 if(!accounts){
  const legacy=await store.getWithMetadata('state',{type:'json'});
  if(!Array.isArray(legacy?.data?.us)||!legacy.data.us.length)return null;
  const us=legacy.data.us.map(old=>{
   const user={...old};
   if(typeof user.code==='string'||typeof user.code==='number')setCode(user,String(user.code));
   else delete user.code;
   return user;
  });
  await store.setJSON(ACCOUNTS_KEY,{us},{onlyIfNew:true});
  accounts=await store.getWithMetadata(ACCOUNTS_KEY,{type:'json'});
 }
 if(!Array.isArray(accounts?.data?.us)||!accounts.data.us.length)return null;
 for(let i=0;i<5;i++){
  const legacy=await store.getWithMetadata('state',{type:'json'});
  if(!legacy)return null;
  if(Array.isArray(legacy.data?.us)&&legacy.data.us.length===0)return accounts;
  const result=await store.setJSON('state',{...legacy.data,us:[]},{onlyIfMatch:legacy.etag});
  if(result.modified)return accounts;
 }
 throw new Error('access_migration_busy');
}

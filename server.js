const express = require('express');
const {createClient} = require('@libsql/client');
const postgres = require('./postgres');
const {whatsappConfig, sendReminder, phonePattern} = require('./whatsapp');
const {randomBytes, scrypt, timingSafeEqual, createHash} = require('node:crypto');
const {promisify} = require('node:util');
const path = require('node:path');
const app = express();
const secure = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
const hash = token => createHash('sha256').update(token).digest('hex');
const derive = promisify(scrypt);
const ttl = 604800;
let db, ready;
const pgUrl = process.env.POSTGRES_URL;
const order = pgUrl ? 'created_at,id' : 'rowid';
const q = async (sql, ...args) => db.execute({sql,args});
function init() {
  return ready ||= (async () => {
    if (process.env.VERCEL && !pgUrl) throw Error('Configure POSTGRES_URL');
    db ||= pgUrl ? postgres(pgUrl) : createClient({url:process.env.DATABASE_URL || 'file:daylist.db'});
    const timestamp = pgUrl ? ', created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()' : '';
    await db.batch([
      ...(pgUrl ? ['SELECT pg_advisory_xact_lock(914563121)', 'CREATE SCHEMA IF NOT EXISTS daylist_private', 'REVOKE ALL ON SCHEMA daylist_private FROM PUBLIC'] : []),
      'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL)',
      `CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL${timestamp})`,
      'CREATE INDEX IF NOT EXISTS lists_owner ON lists(owner)',
      `CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, list TEXT NOT NULL${pgUrl ? ' REFERENCES lists(id) ON DELETE CASCADE' : ''}, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0${timestamp})`,
      'CREATE INDEX IF NOT EXISTS items_list ON items(list)',
      'CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS shares (list TEXT NOT NULL, member TEXT NOT NULL, PRIMARY KEY (list,member))',
      'CREATE INDEX IF NOT EXISTS shares_member ON shares(member)',
      'CREATE TABLE IF NOT EXISTS reminders (owner TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE)',
      'CREATE TABLE IF NOT EXISTS reminder_runs (owner TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (owner,day))',
      ...(pgUrl ? ['ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT', 'ALTER TABLE items ADD COLUMN IF NOT EXISTS due TEXT', 'ALTER TABLE items ADD COLUMN IF NOT EXISTS position INTEGER', 'CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username)'] : [])
    ], 'write');
    if (!pgUrl) {
      const columns = (await q('PRAGMA table_info(items)')).rows.map(c=>c.name);
      if (!columns.includes('due')) await q('ALTER TABLE items ADD COLUMN due TEXT');
      if (!columns.includes('position')) await q('ALTER TABLE items ADD COLUMN position INTEGER');
      const users = (await q('PRAGMA table_info(users)')).rows;
      if (!users.some(c=>c.name==='username')) await q('ALTER TABLE users ADD COLUMN username TEXT');
      await q('CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username)');
    }
  })().catch(e => { ready = undefined; throw e; });
}
const id = () => randomBytes(16).toString('hex');
const now = () => Math.floor(Date.now()/1000);
const cookie = {httpOnly:true,sameSite:'strict',secure,path:'/'};
const cookieName = secure ? '__Host-daylist' : 'daylist';
const token = req => (req.headers.cookie || '').split(/;\s*/).find(c=>c.startsWith(cookieName+'='))?.split('=')[1] || '';
async function user(req) {
  if (!/^[a-f0-9]{64}$/.test(token(req))) return;
  return (await q('SELECT id,email,username FROM users JOIN sessions ON users.id=sessions.owner WHERE token=? AND expires>?',hash(token(req)),now())).rows[0];
}
const fail = (status,message) => Object.assign(Error(message),{status});
function field(value,max,label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length>max) throw fail(400,`${label} must contain 1–${max} characters.`);
  return value.trim();
}
app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"});
  if (secure) res.set('Strict-Transport-Security','max-age=31536000');
  next();
});
app.use('/assets',express.static(path.join(__dirname,'public','assets'),{index:false}));
app.use(express.json({limit:'8kb'}));
// Vercel Cron sends the bearer secret. A database claim prevents duplicate daily sends.
app.get('/api/cron/whatsapp',async(req,res)=>{
  const config=whatsappConfig();
  const supplied=req.get('authorization') || '';
  if(!config || !timingSafeEqual(Buffer.from(hash(supplied),'hex'),Buffer.from(hash(`Bearer ${config.secret}`),'hex'))) throw fail(404,'Not found.');
  await init();
  const day=new Date().toISOString().slice(0,10);
  const recipients=(await q('SELECT reminders.owner,reminders.phone,COUNT(items.id) AS total FROM reminders JOIN lists ON lists.owner=reminders.owner JOIN items ON items.list=lists.id WHERE items.done=0 AND items.due<=? GROUP BY reminders.owner,reminders.phone',day)).rows.filter(row=>config.recipients.has(row.phone));
  let sent=0,failed=0;
  for(let i=0;i<recipients.length;i+=5){
    await Promise.all(recipients.slice(i,i+5).map(async ({owner,phone,total})=>{
      const claim=await q('INSERT INTO reminder_runs (owner,day) SELECT owner,? FROM reminders WHERE owner=? AND phone=? ON CONFLICT(owner,day) DO NOTHING',day,owner,phone);
      if(!claim.rowsAffected)return;
      if(await sendReminder(config,phone,total).catch(()=>false)) sent++;
      else failed++;
    }));
  }
  if(failed) console.error('WhatsApp reminder requests failed:',failed);
  res.json({sent,failed});
});
function usernameField(value){
  const username=field(value,24,'Username').toLowerCase();
  if(!/^[a-z0-9_]{3,24}$/.test(username)) throw fail(400,'Use 3–24 letters, numbers, or underscores for your username.');
  return username;
}
app.use('/api',async(req,res,next)=>{
  if (!['GET','HEAD'].includes(req.method) && (!req.is('application/json') || (req.headers.origin && ![`https://${req.headers.host}`, ...(!secure ? [`http://${req.headers.host}`] : [])].includes(req.headers.origin)))) throw fail(403,'Request not allowed.');
  await init(); next();
});
async function throttle(req, mode, limit) {
  const bucket = Math.floor(now()/900);
  const ip = process.env.VERCEL ? (req.get('x-vercel-forwarded-for') || req.ip) : req.ip;
  const key = hash(`${ip}:${mode}`);
  const attempt = (await q('INSERT INTO attempts VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN attempts.bucket=excluded.bucket THEN attempts.count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count',key,bucket)).rows[0];
  if (attempt.count>limit) throw fail(429,'Too many attempts. Try again in a few minutes.');
  return bucket;
}
const validEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const oauthConfig = () => {
  const {SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_ANON_KEY, APP_URL} = process.env;
  const key=SUPABASE_PUBLISHABLE_KEY || NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || SUPABASE_ANON_KEY || NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!SUPABASE_URL || !key) return null;
  const base=new URL(SUPABASE_URL);
  const deployed=process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin=new URL(APP_URL || (deployed ? `https://${deployed}` : 'http://localhost:3000'));
  if(base.protocol!=='https:' || (secure && origin.protocol!=='https:')) return null;
  return {base:base.origin,key,callback:new URL('/oauth/callback',origin).href};
};
const oauthCookieName=secure?'__Host-daylist-oauth':'daylist-oauth';
const oauthCookie={...cookie,sameSite:'lax'};
app.get('/api/auth/options',(req,res)=>res.json({oauth:!!oauthConfig()}));
app.get('/oauth/start/:provider',(req,res)=>{
  const config=oauthConfig(),provider=req.params.provider;
  if(!config || !['google','github'].includes(provider)) return res.redirect('/login?oauth=unavailable');
  const verifier=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const url=new URL('/auth/v1/authorize',config.base);
  url.search=new URLSearchParams({provider,redirect_to:config.callback,code_challenge:challenge,code_challenge_method:'s256'}).toString();
  res.cookie(oauthCookieName,verifier,{...oauthCookie,maxAge:600000}).redirect(url.href);
});
app.get('/oauth/callback',async(req,res)=>{
  const config=oauthConfig(), code=req.query.code;
  const verifier=(req.headers.cookie||'').split(/;\s*/).find(c=>c.startsWith(oauthCookieName+'='))?.split('=')[1];
  res.clearCookie(oauthCookieName,oauthCookie);
  if(!config || typeof code!=='string' || !/^[A-Za-z0-9_-]{1,512}$/.test(code) || !/^[A-Za-z0-9_-]{43}$/.test(verifier||'')) return res.redirect('/login?oauth=failed');
  const headers={apikey:config.key,'Content-Type':'application/json'};
  try {
    const response=await fetch(new URL('/auth/v1/token?grant_type=pkce',config.base),{method:'POST',headers,body:JSON.stringify({auth_code:code,code_verifier:verifier}),signal:AbortSignal.timeout(8000)});
    if(!response.ok) return res.redirect('/login?oauth=failed');
    const {access_token:accessToken}=await response.json();
    if(typeof accessToken!=='string') return res.redirect('/login?oauth=failed');
    const profile=await fetch(new URL('/auth/v1/user',config.base),{headers:{apikey:config.key,Authorization:`Bearer ${accessToken}`},signal:AbortSignal.timeout(8000)});
    if(!profile.ok) return res.redirect('/login?oauth=failed');
    const {id:subject,email:address,email_confirmed_at:confirmed,app_metadata:metadata}=await profile.json();
    if(typeof subject!=='string'||!subject||!confirmed||typeof address!=='string'||address.length>254||!validEmail(address)||!metadata?.providers?.some?.(p=>p==='google'||p==='github')) return res.redirect('/login?oauth=email');
    await init();
    const uid='oauth_'+hash(`${config.base}:${subject}`);
    let account=(await q('SELECT email FROM users WHERE id=?',uid)).rows[0];
    if(!account){
      const email=address.toLowerCase();
      // Never attach a social identity to an existing Daylist password account by email.
      await q('INSERT INTO users (id,email,salt,password) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',uid,email,id(),randomBytes(64).toString('hex'));
      account=(await q('SELECT email FROM users WHERE id=?',uid)).rows[0];
      if(!account) return res.redirect('/login?oauth=existing');
    }
    await sessionCookie(req,res,uid);
    // Start a fresh same-site navigation so the Strict session cookie is sent.
    res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>Signed in · Daylist</title><script defer src="/assets/oauth-complete.js"></script><main><h1>Signed in</h1><a href="/">Continue to Daylist</a></main></html>');
  } catch(err) {
    console.error('Social sign-in failed:',err.code || err.name);
    res.redirect('/login?oauth=failed');
  }
});
async function sessionCookie(req,res,uid,bucket=Math.floor(now()/900)) {
  const session=randomBytes(32).toString('hex');
  await db.batch([{sql:'DELETE FROM sessions WHERE expires<=? OR token=?',args:[now(),hash(token(req))]},{sql:'DELETE FROM attempts WHERE bucket<?',args:[bucket-1]},{sql:'INSERT INTO sessions VALUES (?,?,?)',args:[hash(session),uid,now()+ttl]}],'write');
  res.cookie(cookieName,session,{...cookie,maxAge:ttl*1000});
}
app.post('/api/auth/:mode',async(req,res)=>{
  const signup = req.params.mode==='signup';
  if (!signup && req.params.mode!=='login') throw fail(404,'Not found.');
  const email = field(req.body?.email,254,'Email').toLowerCase();
  const password = req.body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400,'Enter a valid email address.');
  if (typeof password!=='string' || !password.length || password.length>128) throw fail(400,'Enter a password of up to 128 characters.');
  if (signup && password.length<10) throw fail(400,'Use at least 10 characters for your password.');
  const bucket = await throttle(req, signup?'signup':'login', 30);
  let uid,username;
  if (signup) {
    username=usernameField(req.body?.username);
    uid=id(); const salt=id();
    const result=await q('INSERT INTO users (id,email,salt,password,username) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING',uid,email,salt,(await derive(password,salt,64)).toString('hex'),username);
    if (!result.rowsAffected) {
      const duplicate=(await q('SELECT id FROM users WHERE email=?',email)).rows[0];
      throw fail(409,duplicate?'An account already exists for this email. Sign in instead.':'That username is already taken.');
    }
  } else {
    const account=(await q('SELECT * FROM users WHERE email=?',email)).rows[0];
    const actual=await derive(password,account?.salt || 'daylist-missing-account',64);
    if (!account || account.id.startsWith('oauth_') || !timingSafeEqual(actual,Buffer.from(account.password,'hex'))) throw fail(401,'Incorrect email or password.');
    uid=account.id; username=account.username;
  }
  await sessionCookie(req,res,uid,bucket);
  res.json({email,username});
});
app.post('/api/logout',async(req,res)=>{
  await q('DELETE FROM sessions WHERE token=?',hash(token(req)));
  res.clearCookie(cookieName,cookie).json({ok:true});
});
app.use('/api',async(req,res,next)=>{
  req.user=await user(req);
  if (!req.user) throw fail(401,'Sign in to continue.');
  next();
});
app.patch('/api/profile',async(req,res)=>{
  const username=usernameField(req.body?.username);
  try { await q('UPDATE users SET username=? WHERE id=?',username,req.user.id); }
  catch(err){if(err.code==='23505'||err.code?.startsWith('SQLITE_CONSTRAINT')) throw fail(409,'That username is already taken.');throw err;}
  res.json({username});
});
app.get('/api/profile/whatsapp',async(req,res)=>{
  const reminder=(await q('SELECT phone FROM reminders WHERE owner=?',req.user.id)).rows[0];
  res.json({available:!!whatsappConfig(),phone:reminder?.phone || null});
});
app.put('/api/profile/whatsapp',async(req,res)=>{
  const config=whatsappConfig();
  if(!config) throw fail(503,'WhatsApp reminders are not configured.');
  const {phone,consent}=req.body || {};
  if(typeof phone!=='string'||!phonePattern.test(phone)||consent!==true) throw fail(400,'Enter a number in international format and confirm your consent.');
  if(!config.recipients.has(phone)) throw fail(403,'This number is not enrolled for WhatsApp reminders.');
  try { await q('INSERT INTO reminders (owner,phone) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET phone=excluded.phone',req.user.id,phone); }
  catch(err){if(err.code==='23505'||err.code?.startsWith('SQLITE_CONSTRAINT')) throw fail(409,'This number is already enrolled.');throw err;}
  res.json({ok:true});
});
app.delete('/api/profile/whatsapp',async(req,res)=>{
  await q('DELETE FROM reminders WHERE owner=?',req.user.id);
  res.json({ok:true});
});
app.get('/api/lists',async(req,res)=>{
  const access='(lists.owner=? OR EXISTS (SELECT 1 FROM shares WHERE shares.list=lists.id AND shares.member=?))';
  const uid=req.user.id;
  const itemOrder=pgUrl?'items.created_at,items.id':'items.rowid';
  const result=await db.batch([
    {sql:`SELECT id,name,CASE WHEN owner=? THEN 1 ELSE 0 END AS editable FROM lists WHERE ${access} ORDER BY ${order}`,args:[uid,uid,uid]},
    {sql:`SELECT items.id,items.list,items.text,items.done,items.due FROM items JOIN lists ON lists.id=items.list WHERE ${access} ORDER BY CASE WHEN items.position IS NULL THEN 1 ELSE 0 END,items.position,${itemOrder}`,args:[uid,uid]},
    {sql:'SELECT shares.list,users.email FROM shares JOIN users ON users.id=shares.member JOIN lists ON lists.id=shares.list WHERE lists.owner=? ORDER BY users.email',args:[uid]}
  ],'read');
  const lists=result[0].rows.map(row=>({...row,items:[],sharedWith:[]}));
  const index=new Map(lists.map(list=>[list.id,list]));
  for(const item of result[1].rows) index.get(item.list)?.items.push(item);
  for(const share of result[2].rows) index.get(share.list)?.sharedWith.push(share.email);
  res.json({email:req.user.email,username:req.user.username,lists});
});
const changed=(res,result)=>{if(!result.rowsAffected) throw fail(404,'That list or item was not found.');res.json({ok:true});};
app.post('/api/lists',async(req,res)=>{
  const list=id(); await q('INSERT INTO lists (id,owner,name) VALUES (?,?,?)',list,req.user.id,field(req.body?.name,80,'List name')); res.status(201).json({id:list});
});
app.patch('/api/lists/:list',async(req,res)=>changed(res,await q('UPDATE lists SET name=? WHERE id=? AND owner=?',field(req.body?.name,80,'List name'),req.params.list,req.user.id)));
app.delete('/api/lists/:list',async(req,res)=>{
  const args=[req.params.list,req.user.id];
  const result=await db.batch([{sql:'DELETE FROM items WHERE list IN (SELECT id FROM lists WHERE id=? AND owner=?)',args},{sql:'DELETE FROM shares WHERE list IN (SELECT id FROM lists WHERE id=? AND owner=?)',args},{sql:'DELETE FROM lists WHERE id=? AND owner=?',args}],'write');
  changed(res,result[2]);
});
function dueDate(value){
  if(value===undefined||value===null||value==='') return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw fail(400,'Enter a valid due date.');
  const parsed=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==value) throw fail(400,'Enter a valid due date.');
  return value;
}
app.post('/api/lists/:list/shares',async(req,res)=>{
  const email=field(req.body?.email,254,'Email').toLowerCase();
  if(!validEmail(email)||email===req.user.email) throw fail(400,'Enter another person’s account email.');
  const result=await q('INSERT INTO shares (list,member) SELECT lists.id,users.id FROM lists CROSS JOIN users WHERE lists.id=? AND lists.owner=? AND users.email=? ON CONFLICT(list,member) DO NOTHING',req.params.list,req.user.id,email);
  if(!result.rowsAffected) throw fail(404,'Cannot share with this account, or it already has access.');
  res.json({ok:true});
});
app.delete('/api/lists/:list/shares',async(req,res)=>changed(res,await q('DELETE FROM shares WHERE list IN (SELECT id FROM lists WHERE id=? AND owner=?) AND member IN (SELECT id FROM users WHERE email=?)',req.params.list,req.user.id,field(req.body?.email,254,'Email').toLowerCase())));
app.delete('/api/lists/:list/completed',async(req,res)=>{
  await q('DELETE FROM items WHERE done=1 AND list IN (SELECT id FROM lists WHERE id=? AND owner=?)',req.params.list,req.user.id);
  res.json({ok:true});
});
app.patch('/api/lists/:list/order',async(req,res)=>{
  const ids=req.body?.ids;
  if(!Array.isArray(ids)||!ids.length||ids.length>200||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||!/^[a-f0-9]{32}$/.test(x))) throw fail(400,'Invalid task order (maximum 200 tasks).');
  const marks=ids.map(()=>'?').join(',');
  const cases=ids.map((_,i)=>`WHEN ? THEN ${i}`).join(' ');
  const result=await q(`UPDATE items SET position=CASE id ${cases} ELSE position END WHERE list=? AND id IN (${marks}) AND list IN (SELECT id FROM lists WHERE owner=? AND id=?) AND (SELECT COUNT(*) FROM items AS current_items WHERE current_items.list=? AND current_items.id IN (${marks}))=? AND (SELECT COUNT(*) FROM items AS all_items WHERE all_items.list=?)=?`,...ids,req.params.list,...ids,req.user.id,req.params.list,req.params.list,...ids,ids.length,req.params.list,ids.length);
  if(!result.rowsAffected) throw fail(409,'This order could not be saved. Refresh the list and try again.');
  res.json({ok:true});
});
app.post('/api/lists/:list/items',async(req,res)=>changed(res,await q('INSERT INTO items (id,list,text,due) SELECT ?,id,?,? FROM lists WHERE id=? AND owner=?',id(),field(req.body?.text,300,'Task'),dueDate(req.body?.due),req.params.list,req.user.id)));
const itemScope=' WHERE id=? AND list IN (SELECT id FROM lists WHERE id=? AND owner=?)';
const itemArgs=req=>[req.params.item,req.params.list,req.user.id];
app.patch('/api/lists/:list/items/:item',async(req,res)=>{
  const done=req.body?.done;
  if(typeof done==='boolean') return changed(res,await q('UPDATE items SET done=?'+itemScope,Number(done),...itemArgs(req)));
  const text=field(req.body?.text,300,'Task');
  if (Object.hasOwn(req.body,'due')) return changed(res,await q('UPDATE items SET text=?,due=?'+itemScope,text,dueDate(req.body.due),...itemArgs(req)));
  changed(res,await q('UPDATE items SET text=?'+itemScope,text,...itemArgs(req)));
});
app.delete('/api/lists/:list/items/:item',async(req,res)=>changed(res,await q('DELETE FROM items'+itemScope,...itemArgs(req))));
app.get(['/', '/login','/signup'],async(req,res)=>{
  await init();
  const signedIn=!!await user(req);
  if(req.path==='/'&&!signedIn) return res.redirect('/login');
  if(req.path!=='/'&&signedIn) return res.redirect('/');
  res.sendFile(path.join(__dirname,'index.html'));
});
app.use((req,res)=>res.status(404).json({error:'Not found.'}));
app.use((err,req,res,next)=>{
  const status=err.status || 500;
  if(status>=500) console.error('Request failed:',err.code || err.name);
  res.status(status).json({error:status>=500?'The service is temporarily unavailable. Try again shortly.':status===400 && err.type?'Invalid request body.':err.message});
});
module.exports=app;
if(require.main===module && !process.env.VERCEL) app.listen(process.env.PORT || 3000,'0.0.0.0');

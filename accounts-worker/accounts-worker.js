// Travel Wrapped Maker — accounts + trips + gallery backend (Cloudflare Worker + D1)
// ============================================================================
// SETUP (one time, ~10 minutes, free tier):
//   1. Cloudflare dashboard -> Workers & Pages -> Create Worker, paste this file.
//   2. Storage & Databases -> D1 -> create database "travel-wrapped".
//      Run the SCHEMA below in its console.
//   3. Worker -> Settings -> Bindings: add D1 binding named DB -> that database.
//   4. Worker -> Settings -> Variables: add secrets/vars:
//        JWT_SECRET     = a long random string (keep secret!)
//        ALLOWED_ORIGIN = https://your-site.example   (your page's exact origin)
//        ADMIN_KEY      = another long random string (gallery moderation)
//        DEV_MODE       = "1" only while testing (magic links return the token
//                         in the response instead of emailing it — never in prod)
//   5. Deploy, copy the worker URL into Travel Wrapped Maker -> Cloud account.
//
// SCHEMA (run once in D1 console):
//   CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass_hash TEXT,salt TEXT,created_at INTEGER);
//   CREATE TABLE trips(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT,route_json TEXT NOT NULL,updated_at INTEGER);
//   CREATE TABLE gallery(id TEXT PRIMARY KEY,user_id TEXT,title TEXT,caption TEXT,share_link TEXT,route_json TEXT,status TEXT DEFAULT 'pending',created_at INTEGER);
//   CREATE TABLE magic_tokens(token_hash TEXT PRIMARY KEY,email TEXT,expires_at INTEGER);
//   CREATE TABLE rate_limits(bucket TEXT PRIMARY KEY,count INTEGER,window_start INTEGER);
//
// SECURITY NOTES: passwords PBKDF2-SHA256 100k iterations + per-user salt;
// JWT HS256 sessions (7 days); per-IP rate limits; strict input validation;
// CORS locked to ALLOWED_ORIGIN; gallery submissions pending until an admin
// approves with ADMIN_KEY. Magic-link email: wire sendMagicEmail() to your
// provider (Resend/MailChannels/SES) — until then use DEV_MODE locally only.

const json=(data,status=200,origin)=>new Response(JSON.stringify(data),{status,headers:{
  "Content-Type":"application/json","Access-Control-Allow-Origin":origin||"",
  "Access-Control-Allow-Headers":"Content-Type, Authorization, X-Admin-Key",
  "Access-Control-Allow-Methods":"GET, POST, PUT, DELETE, OPTIONS","Vary":"Origin"}});
const enc=new TextEncoder();
const b64url=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64url=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
async function sha256hex(text){
  const h=await crypto.subtle.digest("SHA-256",enc.encode(text));
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function hashPassword(password,saltB64){
  const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits(
    {name:"PBKDF2",salt:fromB64url(saltB64),iterations:100000,hash:"SHA-256"},key,256);
  return b64url(bits);
}
async function signJWT(payload,secret){
  const head=b64url(enc.encode(JSON.stringify({alg:"HS256",typ:"JWT"})));
  const body=b64url(enc.encode(JSON.stringify(payload)));
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",key,enc.encode(head+"."+body));
  return head+"."+body+"."+b64url(sig);
}
async function verifyJWT(token,secret){
  try{
    const [head,body,sig]=token.split(".");
    const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const ok=await crypto.subtle.verify("HMAC",key,fromB64url(sig),enc.encode(head+"."+body));
    if(!ok) return null;
    const payload=JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if(payload.exp<Date.now()/1000) return null;
    return payload;
  }catch{ return null; }
}
async function rateLimit(env,bucket,limit,windowSec){
  const now=Math.floor(Date.now()/1000);
  const row=await env.DB.prepare("SELECT count,window_start FROM rate_limits WHERE bucket=?").bind(bucket).first();
  if(!row||now-row.window_start>=windowSec){
    await env.DB.prepare("INSERT OR REPLACE INTO rate_limits(bucket,count,window_start) VALUES(?,1,?)")
      .bind(bucket,now).run();
    return true;
  }
  if(row.count>=limit) return false;
  await env.DB.prepare("UPDATE rate_limits SET count=count+1 WHERE bucket=?").bind(bucket).run();
  return true;
}
const clean=(v,max)=>String(v==null?"":v).replace(/[\u0000-\u001F\u007F]/g,"").slice(0,max);
const validEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)&&e.length<=254;
async function sendMagicEmail(env,email,link){
  // TODO: connect your email provider here (Resend/MailChannels/SES).
  // Never log the link in production.
  if(env.DEV_MODE==="1") return link;
  return null;
}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    const origin=env.ALLOWED_ORIGIN||"";
    if(req.method==="OPTIONS") return json({},204,origin);
    if(origin&&req.headers.get("Origin")&&req.headers.get("Origin")!==origin)
      return json({error:"origin not allowed"},403,origin);
    const ip=req.headers.get("CF-Connecting-IP")||"unknown";
    const path=url.pathname;
    const body=req.method==="GET"?{}:await req.json().catch(()=>({}));
    const auth=async()=>{
      const h=req.headers.get("Authorization")||"";
      if(!h.startsWith("Bearer ")) return null;
      return verifyJWT(h.slice(7),env.JWT_SECRET);
    };
    const session=async user=>({ token:await signJWT(
      {sub:user.id,email:user.email,exp:Math.floor(Date.now()/1000)+7*86400},env.JWT_SECRET),
      user:{id:user.id,email:user.email} });

    if(path==="/health") return json({ok:true,service:"wanderloop-accounts",version:"1.1.0"},200,origin);
    if(path==="/metrics/health") return json({ok:true},200,origin);

    if(path==="/auth/register"&&req.method==="POST"){
      if(!await rateLimit(env,"reg:"+ip,10,3600)) return json({error:"rate limited"},429,origin);
      const email=clean(body.email,254).toLowerCase(), password=String(body.password||"");
      if(!validEmail(email)||password.length<8) return json({error:"valid email + 8+ char password required"},400,origin);
      const exists=await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
      if(exists) return json({error:"account already exists — sign in"},409,origin);
      const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
      const user={id:crypto.randomUUID(),email};
      await env.DB.prepare("INSERT INTO users(id,email,pass_hash,salt,created_at) VALUES(?,?,?,?,?)")
        .bind(user.id,email,await hashPassword(password,salt),salt,Date.now()).run();
      return json(await session(user),201,origin);
    }
    if(path==="/auth/login"&&req.method==="POST"){
      if(!await rateLimit(env,"login:"+ip,20,3600)) return json({error:"rate limited"},429,origin);
      const email=clean(body.email,254).toLowerCase(), password=String(body.password||"");
      const user=await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(email).first();
      if(!user||!user.pass_hash||await hashPassword(password,user.salt)!==user.pass_hash)
        return json({error:"email or password incorrect"},401,origin);
      return json(await session(user),200,origin);
    }
    if(path==="/auth/magic"&&req.method==="POST"){
      if(!await rateLimit(env,"magic:"+ip,5,3600)) return json({error:"rate limited"},429,origin);
      const email=clean(body.email,254).toLowerCase();
      if(!validEmail(email)) return json({error:"valid email required"},400,origin);
      const token=b64url(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare("INSERT OR REPLACE INTO magic_tokens(token_hash,email,expires_at) VALUES(?,?,?)")
        .bind(await sha256hex(token),email,Date.now()+15*60000).run();
      const devLink=await sendMagicEmail(env,email,"travel-wrapped magic token: "+token);
      return json({ok:true,message:"If that email can sign in, a link is on its way.",
        ...(env.DEV_MODE==="1"?{devToken:token}:{})},200,origin);
    }
    if(path==="/auth/magic/verify"&&req.method==="POST"){
      const token=String(body.token||"");
      const row=await env.DB.prepare("SELECT email,expires_at FROM magic_tokens WHERE token_hash=?")
        .bind(await sha256hex(token)).first();
      if(!row||row.expires_at<Date.now()) return json({error:"link expired — request a new one"},401,origin);
      await env.DB.prepare("DELETE FROM magic_tokens WHERE token_hash=?").bind(await sha256hex(token)).run();
      let user=await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(row.email).first();
      if(!user){
        user={id:crypto.randomUUID(),email:row.email};
        await env.DB.prepare("INSERT INTO users(id,email,created_at) VALUES(?,?,?)")
          .bind(user.id,row.email,Date.now()).run();
      }
      return json(await session(user),200,origin);
    }
    if(path==="/auth/me"&&req.method==="DELETE"){
      const me=await auth(); if(!me) return json({error:"sign in required"},401,origin);
      await env.DB.prepare("DELETE FROM trips WHERE user_id=?").bind(me.sub).run();
      await env.DB.prepare("DELETE FROM gallery WHERE user_id=?").bind(me.sub).run();
      await env.DB.prepare("DELETE FROM users WHERE id=?").bind(me.sub).run();
      return json({ok:true,deleted:true},200,origin);
    }

    if(path==="/trips"&&req.method==="GET"){
      const me=await auth(); if(!me) return json({error:"sign in required"},401,origin);
      const rows=await env.DB.prepare("SELECT id,name,route_json,updated_at FROM trips WHERE user_id=? ORDER BY updated_at DESC LIMIT 200")
        .bind(me.sub).all();
      return json({trips:rows.results.map(r=>({id:r.id,name:r.name,route:JSON.parse(r.route_json),updatedAt:r.updated_at}))},200,origin);
    }
    if(path==="/trips"&&req.method==="POST"){
      const me=await auth(); if(!me) return json({error:"sign in required"},401,origin);
      if(!await rateLimit(env,"trips:"+me.sub,120,3600)) return json({error:"rate limited"},429,origin);
      const name=clean(body.name,60)||"Trip";
      const routeJson=JSON.stringify(body.route||{});
      if(routeJson.length>100000||!Array.isArray((body.route||{}).stops))
        return json({error:"invalid route"},400,origin);
      const id=clean(body.id,64)||crypto.randomUUID();
      await env.DB.prepare("INSERT OR REPLACE INTO trips(id,user_id,name,route_json,updated_at) VALUES(?,?,?,?,?)")
        .bind(id,me.sub,name,routeJson,Date.now()).run();
      return json({ok:true,id},201,origin);
    }
    const tripMatch=path.match(/^\/trips\/([\w-]+)$/);
    if(tripMatch&&req.method==="DELETE"){
      const me=await auth(); if(!me) return json({error:"sign in required"},401,origin);
      await env.DB.prepare("DELETE FROM trips WHERE id=? AND user_id=?").bind(tripMatch[1],me.sub).run();
      return json({ok:true},200,origin);
    }

    if(path==="/gallery"&&req.method==="GET"){
      const rows=await env.DB.prepare(
        "SELECT id,title,caption,share_link,created_at FROM gallery WHERE status='approved' ORDER BY created_at DESC LIMIT 60").all();
      const res=json({items:rows.results},200,origin);
      res.headers.set("Cache-Control","public, max-age=60, s-maxage=300, stale-while-revalidate=600");
      return res;
    }
    if(path==="/gallery"&&req.method==="POST"){
      const me=await auth(); if(!me) return json({error:"sign in required"},401,origin);
      if(!await rateLimit(env,"gallery:"+me.sub,10,86400)) return json({error:"rate limited"},429,origin);
      const title=clean(body.title,80), caption=clean(body.caption,600);
      const shareLink=clean(body.shareLink,4000);
      const routeJson=JSON.stringify(body.route||{});
      if(!title||routeJson.length>100000) return json({error:"invalid submission"},400,origin);
      const id=crypto.randomUUID();
      await env.DB.prepare("INSERT INTO gallery(id,user_id,title,caption,share_link,route_json,status,created_at) VALUES(?,?,?,?,?,?,?,?)")
        .bind(id,me.sub,title,caption,shareLink,routeJson,"pending",Date.now()).run();
      return json({ok:true,id,status:"pending"},201,origin);
    }
    const approveMatch=path.match(/^\/gallery\/([\w-]+)\/approve$/);
    if(approveMatch&&req.method==="POST"){
      if(!env.ADMIN_KEY||req.headers.get("X-Admin-Key")!==env.ADMIN_KEY)
        return json({error:"admin key required"},403,origin);
      await env.DB.prepare("UPDATE gallery SET status='approved' WHERE id=?").bind(approveMatch[1]).run();
      return json({ok:true,approved:approveMatch[1]},200,origin);
    }
    return json({error:"not found"},404,origin);
  }
};

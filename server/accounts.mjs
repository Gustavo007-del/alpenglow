import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { Pool } from 'pg'

const derive = promisify(scrypt)
const digest = text => createHash('sha256').update(text).digest('hex')
const lifetime = 30*86400
const schema = `
CREATE TABLE IF NOT EXISTS rabitcon_players (
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL,
  email TEXT, password_hash TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 1,
  xp BIGINT NOT NULL DEFAULT 0, unlocked_items TEXT NOT NULL DEFAULT '[]',
  progression TEXT NOT NULL DEFAULT '{}', created_at BIGINT NOT NULL, last_login BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS rabitcon_sessions (
  digest TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES rabitcon_players(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS rabitcon_expiry ON rabitcon_sessions(expires);
CREATE TABLE IF NOT EXISTS rabitcon_limits (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires BIGINT NOT NULL);
`

async function database(url, filename) {
  if (!url) {
    const {DatabaseSync}=await import('node:sqlite')
    const db=new DatabaseSync(filename)
    db.exec('PRAGMA busy_timeout=5000;'+schema)
    return {query:(sql,args=[])=>db.prepare(sql).get(...args),close:()=>db.close()}
  }
  const address=new URL(url)
  if(address.searchParams.get('sslmode')==='require') address.searchParams.set('sslmode','verify-full')
  const pool=new Pool({connectionString:address.href,max:3,idleTimeoutMillis:5000,connectionTimeoutMillis:9000})
  pool.on('error',()=>console.warn('Rabitcon database connection closed'))
  try {
    await pool.query("BEGIN; SELECT pg_advisory_xact_lock(hashtext('rabitcon_accounts'));"+schema+
      'ALTER TABLE rabitcon_players ENABLE ROW LEVEL SECURITY; ALTER TABLE rabitcon_sessions ENABLE ROW LEVEL SECURITY; ALTER TABLE rabitcon_limits ENABLE ROW LEVEL SECURITY; COMMIT')
  } catch(e) { await pool.end(); throw e }
  return {async query(sql,args=[]){
    let i=0
    return (await pool.query(sql.replaceAll('?',()=>'$'+(++i)),args)).rows[0]
  },close:()=>pool.end()}
}

async function passwordKey(password,salt) {
  return derive(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
}
function profile(row) {
  return {id:row.id,username:row.username,name:row.display_name,level:row.level,xp:Number(row.xp),
    unlockedItems:JSON.parse(row.unlocked_items),progression:JSON.parse(row.progression),
    createdAt:Number(row.created_at),lastLogin:Number(row.last_login)}
}

export function accounts({url,filename='.rabitcon.sqlite',secure=!!url}={}) {
  const cookie=secure?'__Host-rabitcon':'rabitcon'
  const attributes='; HttpOnly; SameSite=Lax; Path=/'+(secure?'; Secure':'')
  let pending, hashing=0
  async function query(sql,...args) {
    pending ??= database(url,filename).catch(error=>{pending=null;throw error})
    return (await pending).query(sql,args)
  }
  function read(req) {
    const token=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)
    return token && /^[\w-]{43}$/.test(token) ? digest(token) : null
  }
  async function session(key) {
    if(!key) return null
    const row=await query('SELECT p.*,s.expires FROM rabitcon_players p JOIN rabitcon_sessions s ON p.id=s.player_id WHERE s.digest=? AND s.expires>?',key,Date.now())
    return row ? {profile:profile(row),expires:Number(row.expires)} : null
  }
  const authenticate=req=>{
    const key=read(req)
    return async()=>session(key)
  }
  async function handle(req,res) {
    res.setHeader('Cache-Control','private, no-store')
    const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))}
    const fail=(status,error)=>send(status,{error})
    const key=read(req)
    try {
      if(req.method==='GET') return send(200,{player:(await session(key))?.profile??null})
      if(req.method!=='POST') return fail(405,'Use POST.')
      if(req.headers['content-type']?.split(';')[0]!=='application/json' ||
         ![('https://'+req.headers.host),...(!secure?['http://'+req.headers.host]:[])].includes(req.headers.origin))
        return fail(403,'Open the site directly to continue.')
      let data=req.body
      if(data===undefined) {
        const chunks=[]
        let size=0
        for await(const chunk of req) {
          size+=chunk.length
          if(size>8192) return fail(413,'Please shorten your entry.')
          chunks.push(chunk)
        }
        data=Buffer.concat(chunks).toString()
      }
      if(typeof data==='string') {
        try { data=JSON.parse(data) } catch { return fail(400,'Invalid request.') }
      }
      if(!data || JSON.stringify(data).length>8192) return fail(400,'Invalid request.')
      const {action,password}=data
      if(action==='logout') {
        if(key) await query('DELETE FROM rabitcon_sessions WHERE digest=?',key)
        res.setHeader('Set-Cookie',cookie+'=; Max-Age=0'+attributes)
        return send(200,{player:null})
      }
      const username=typeof data.username==='string'?data.username.trim().toLowerCase():''
      if(!['login','register'].includes(action)||!/^[a-z0-9_]{1,24}$/.test(username)) return fail(400,'Use 1–24 letters, numbers or underscores for your username.')
      if(typeof password!=='string'||!password.length) return fail(400,'Enter a password.')
      const name=typeof data.name==='string'?data.name.trim():''
      const email=typeof data.email==='string'?data.email.trim():''
      if(action==='register'){
        if(!name||name.length>32||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name))return fail(400,'Enter a display name up to 32 characters.')
        if(email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return fail(400,'Check your email address or leave it blank.')
      }
      const now=Date.now()
      const ip=(secure && req.headers['x-vercel-forwarded-for']) || req.socket.remoteAddress || 'local'
      const window=Math.floor(now/60000)
      const limit=await query(`INSERT INTO rabitcon_limits(bucket,attempts,expires) VALUES (?,1,?)
        ON CONFLICT(bucket) DO UPDATE SET attempts=rabitcon_limits.attempts+1 RETURNING attempts`,digest(ip+':'+window),now+120000)
      if(limit.attempts>30||hashing>=3) return fail(429,'Please wait a moment and try again.')
      let row
      hashing++
      try {
        if(action==='register') {
          const salt=randomBytes(16).toString('hex')
          const hash=salt+':'+(await passwordKey(password,salt)).toString('hex')
          row=await query(`INSERT INTO rabitcon_players(id,username,display_name,email,password_hash,created_at,last_login)
            VALUES (?,?,?,?,?,?,?) ON CONFLICT(username) DO NOTHING RETURNING *`,randomUUID(),username,name,email||null,hash,now,now)
          if(!row)return fail(409,'That username is taken. Try another.')
        } else {
          const account=await query('SELECT * FROM rabitcon_players WHERE username=?',username)
          const [salt,stored]=account?.password_hash.split(':')||['0'.repeat(32),'0'.repeat(128)]
          const actual=await passwordKey(password,salt)
          if(!timingSafeEqual(actual,Buffer.from(stored,'hex'))||!account)return fail(401,'Incorrect username or password.')
          row=await query('UPDATE rabitcon_players SET last_login=? WHERE id=? RETURNING *',now,account.id)
        }
      } finally {hashing--}
      const token=randomBytes(32).toString('base64url')
      await query('DELETE FROM rabitcon_limits WHERE expires<=?',now)
      await query('DELETE FROM rabitcon_sessions WHERE expires<=? OR digest=?',now,key)
      await query('INSERT INTO rabitcon_sessions(digest,player_id,expires) VALUES (?,?,?)',digest(token),row.id,now+lifetime*1000)
      res.setHeader('Set-Cookie',cookie+'='+token+'; Max-Age='+lifetime+attributes)
      send(200,{player:profile(row)})
    } catch(error) {
      console.error('Account service unavailable',error.code||error.name)
      fail(503,'Could not reach Rabitcon. Please try again.')
    }
  }
  return {handle,authenticate,async close(){if(pending)await (await pending).close()}}
}

// Kreator — Cloudflare Worker: static site (./public) + JSON API on D1.
// API: POST /api/<fn> with a JSON body. Errors come back as {message: "<code>"}.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    admin_token TEXT NOT NULL UNIQUE,
    creator_hash TEXT,
    theme TEXT NOT NULL,
    kid TEXT NOT NULL,
    age INTEGER NOT NULL,
    party_date TEXT NOT NULL,
    time_from TEXT, time_to TEXT,
    place TEXT, address TEXT, message TEXT,
    rsvp_deadline TEXT, phone TEXT,
    invited INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS parties_date_idx ON parties (party_date)`,
  `CREATE INDEX IF NOT EXISTS parties_creator_idx ON parties (creator_hash, created_at)`,
  `CREATE TABLE IF NOT EXISTS rsvps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    guest TEXT NOT NULL,
    guest_key TEXT NOT NULL,
    status TEXT NOT NULL,
    adults INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (party_id, guest_key))`
];

let ready = null;
const ensure = env => (ready ??= env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).catch(e => { ready = null; throw e; }));

/* ---------- helpers ---------- */
class ApiError extends Error {}
const bad = code => { throw new ApiError(code); };
const ALPH = 'abcdefghjkmnpqrstuvwxyz23456789';
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const newSlug = () => [...rnd(8)].map(b => ALPH[b % ALPH.length]).join('');
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const newToken = () => hex(rnd(24));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const str = (v, max) => { const s = (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max); return s || null; };
const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validDate = s => typeof s === 'string' && DATE.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const THEMES = ['svemir', 'dino', 'more', 'cirkus', 'fudbal', 'detektiv', 'robot', 'koncert'];
const STATUSES = ['da', 'mozda', 'ne'];
const isToken = t => typeof t === 'string' && /^[a-f0-9]{48}$/.test(t);
const normSlug = s => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const isSlug = s => /^[a-z0-9]{6,12}$/.test(s);

const clean = p => {
  if (!p || typeof p !== 'object') bad('ime_slavljenika');
  const kid = str(p.kid, 24); if (!kid) bad('ime_slavljenika');
  const date = String(p.date || ''); if (!validDate(date)) bad('datum');
  const dl = String(p.deadline || '');
  return {
    theme: THEMES.includes(p.theme) ? p.theme : 'svemir', kid, age: int(p.age, 1, 18, 1), date,
    from: TIME.test(p.from || '') ? p.from : null, to: TIME.test(p.to || '') ? p.to : null,
    place: str(p.place, 60), addr: str(p.addr, 120), msg: str(p.msg, 200),
    deadline: validDate(dl) ? dl : null, phone: str(p.phone, 30), inv: int(p.inv, 0, 200, 0)
  };
};
const pub = r => ({slug: r.slug, theme: r.theme, kid: r.kid, age: r.age, date: r.party_date, from: r.time_from, to: r.time_to,
  place: r.place, addr: r.address, msg: r.message, deadline: r.rsvp_deadline, phone: r.phone});
const partyByToken = (env, t) => isToken(t) ? env.DB.prepare('SELECT * FROM parties WHERE admin_token = ?').bind(t).first() : null;

/* ---------- API ---------- */
const H = {
  async create_party(env, b, req) {
    const p = clean(b.p), t = today();
    if (p.date < addDays(t, -1) || p.date > addDays(t, 400)) bad('datum');
    const ip = req.headers.get('cf-connecting-ip');
    const who = ip ? await sha('kreator|' + ip) : null, now = Date.now();
    if (who) {
      const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM parties WHERE creator_hash = ? AND created_at > ?').bind(who, now - 3600e3).first();
      if (r && r.n >= 20) bad('previse_zahteva');
    }
    const token = newToken();
    for (let i = 0; i < 5; i++) {
      const slug = newSlug();
      try {
        await env.DB.prepare(`INSERT INTO parties (slug, admin_token, creator_hash, theme, kid, age, party_date, time_from, time_to,
            place, address, message, rsvp_deadline, phone, invited, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(slug, token, who, p.theme, p.kid, p.age, p.date, p.from, p.to, p.place, p.addr, p.msg, p.deadline, p.phone, p.inv, now, now).run();
        return {slug, token};
      } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; }
    }
    throw new Error('slug');
  },

  async update_party(env, b) {
    if (!isToken(b.p_token)) bad('nije_pronadjeno');
    const p = clean(b.p);
    const r = await env.DB.prepare(`UPDATE parties SET theme = ?, kid = ?, age = ?, party_date = ?, time_from = ?, time_to = ?,
        place = ?, address = ?, message = ?, rsvp_deadline = ?, phone = ?, invited = ?, updated_at = ? WHERE admin_token = ?`)
      .bind(p.theme, p.kid, p.age, p.date, p.from, p.to, p.place, p.addr, p.msg, p.deadline, p.phone, p.inv, Date.now(), b.p_token).run();
    if (!r.meta || !r.meta.changes) bad('nije_pronadjeno');
    const row = await env.DB.prepare('SELECT slug FROM parties WHERE admin_token = ?').bind(b.p_token).first();
    return {slug: row && row.slug};
  },

  async get_party(env, b) {
    const s = normSlug(b.p_slug);
    if (!isSlug(s)) return null;
    const r = await env.DB.prepare('SELECT * FROM parties WHERE slug = ?').bind(s).first();
    return r ? pub(r) : null;
  },

  async submit_rsvp(env, b) {
    const s = normSlug(b.p_slug);
    if (!isSlug(s)) bad('nije_pronadjeno');
    const party = await env.DB.prepare('SELECT id, party_date FROM parties WHERE slug = ?').bind(s).first();
    if (!party) bad('nije_pronadjeno');
    if (party.party_date < addDays(today(), -1)) bad('zurka_prosla');
    const guest = str(b.p_guest, 40); if (!guest) bad('ime_gosta');
    if (!STATUSES.includes(b.p_status)) bad('odgovor');
    const key = guest.toLowerCase();
    const known = await env.DB.prepare('SELECT 1 AS k FROM rsvps WHERE party_id = ? AND guest_key = ?').bind(party.id, key).first();
    if (!known) {
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM rsvps WHERE party_id = ?').bind(party.id).first();
      if (c && c.n >= 300) bad('previse_odgovora');
    }
    const adults = b.p_status === 'ne' ? 0 : int(b.p_adults, 0, 6, 0), now = Date.now();
    await env.DB.prepare(`INSERT INTO rsvps (party_id, guest, guest_key, status, adults, note, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (party_id, guest_key) DO UPDATE SET guest = excluded.guest, status = excluded.status,
          adults = excluded.adults, note = excluded.note, updated_at = excluded.updated_at`)
      .bind(party.id, guest, key, b.p_status, adults, str(b.p_note, 200), now, now).run();
    return {ok: true};
  },

  async get_board(env, b) {
    const p = await partyByToken(env, b.p_token);
    if (!p) return null;
    const {results} = await env.DB.prepare('SELECT guest, status, adults, note, updated_at FROM rsvps WHERE party_id = ? ORDER BY updated_at DESC').bind(p.id).all();
    return {
      party: {...pub(p), inv: p.invited},
      rsvps: (results || []).map(r => ({guest: r.guest, status: r.status, adults: r.adults, note: r.note, at: new Date(r.updated_at).toISOString()}))
    };
  },

  async remove_rsvp(env, b) {
    const p = await partyByToken(env, b.p_token);
    if (!p) bad('nije_pronadjeno');
    const key = (str(b.p_guest, 40) || '').toLowerCase();
    await env.DB.prepare('DELETE FROM rsvps WHERE party_id = ? AND guest_key = ?').bind(p.id, key).run();
    return {ok: true};
  },

  async delete_party(env, b) {
    const p = await partyByToken(env, b.p_token);
    if (!p) return {ok: false};
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rsvps WHERE party_id = ?').bind(p.id),
      env.DB.prepare('DELETE FROM parties WHERE id = ?').bind(p.id)
    ]);
    return {ok: true};
  }
};

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}
});

const api = async (req, env, url) => {
  if (req.method !== 'POST') return json({message: 'metod'}, 405);
  const fn = url.pathname.slice(5);
  if (!Object.hasOwn(H, fn)) return json({message: 'nepoznato'}, 404);
  const origin = req.headers.get('origin');
  if (origin && origin !== url.origin) return json({message: 'zabranjeno'}, 403);
  let body;
  try {
    const text = await req.text();
    if (text.length > 16384) return json({message: 'prevelik_zahtev'}, 413);
    body = JSON.parse(text || '{}');
  } catch (e) { return json({message: 'los_zahtev'}, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  try {
    await ensure(env);
    return json(await H[fn](env, body, req));
  } catch (e) {
    if (e instanceof ApiError) return json({message: e.message}, 400);
    console.error('api', fn, e && e.stack || e);
    return json({message: 'greska'}, 500);
  }
};

const cleanup = async env => {
  await ensure(env);
  const cutoff = addDays(today(), -30);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rsvps WHERE party_id IN (SELECT id FROM parties WHERE party_date < ?)').bind(cutoff),
    env.DB.prepare('DELETE FROM parties WHERE party_date < ?').bind(cutoff)
  ]);
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return api(req, env, url);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanup(env));
  }
};

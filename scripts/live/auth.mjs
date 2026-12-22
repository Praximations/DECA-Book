// Sign-in for the live workspace: one team passcode plus the name you want others to see.
// The passcode lives only on the host computer (.live/secret.json, never committed).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COOKIE = 'deca_live';
const MAX_AGE = 30 * 24 * 3600; // seconds
const WORDS = ['olive', 'lemon', 'honey', 'basil', 'fig', 'grove', 'harvest', 'coast', 'amber', 'thyme', 'cedar', 'saffron', 'pepper', 'marble', 'sunrise', 'orchard'];

export function loadSecrets(stateDir, { passcode } = {}) {
  const file = path.join(stateDir, 'secret.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const pick = () => WORDS[crypto.randomInt(WORDS.length)];
  if (passcode) s.passcode = passcode;
  if (!s.passcode) s.passcode = `${pick()}-${pick()}-${crypto.randomInt(100, 1000)}`;
  if (!s.cookieSecret) s.cookieSecret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s, null, 1));
  // The host key changes every start and is only shown on the host's screen
  return { ...s, hostKey: `${crypto.randomInt(100, 1000)}-${crypto.randomInt(100, 1000)}` };
}

const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

export function makeAuth(secrets) {
  const sign = (body) => crypto.createHmac('sha256', secrets.cookieSecret).update(body).digest('base64url');
  const fails = new Map(); // address -> { n, until }
  let recent = [];

  const address = (req) => String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?');

  return {
    hostKeyOk: (key) => same(String(key || '').trim(), secrets.hostKey),

    /** The signed-in person for this request, or null. */
    user(req, token) {
      const m = token ? [null, token] : (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
      if (!m) return null;
      const [body, sig] = m[1].split('.');
      if (!body || !sig || !same(sig, sign(body))) return null;
      try {
        const u = JSON.parse(Buffer.from(body, 'base64url').toString());
        return u.e > Date.now() / 1000 ? { name: u.n } : null;
      } catch { return null; }
    },

    /** Checks a sign-in attempt. Returns { cookie } or { error, wait }. */
    login(req, { passcode, name }) {
      const who = address(req), now = Date.now();
      recent = recent.filter((t) => now - t < 60_000);
      const f = fails.get(who);
      if ((f && f.until > now) || recent.length > 40) return { error: 'Too many wrong tries. Wait a minute and try again.', wait: true };
      const clean = String(name || '').replace(/[<>"'&\\\x00-\x1f]/g, '').trim().slice(0, 30);
      if (!clean) return { error: 'Type the name your team will see.' };
      if (!same(String(passcode || '').trim().toLowerCase(), secrets.passcode.toLowerCase())) {
        recent.push(now);
        const n = (f?.n || 0) + 1;
        fails.set(who, { n, until: n >= 6 ? now + 60_000 : 0 });
        if (n >= 6) fails.set(who, { n: 0, until: now + 60_000 });
        return { error: 'That passcode is not right.' };
      }
      fails.delete(who);
      const body = Buffer.from(JSON.stringify({ n: clean, e: Math.floor(now / 1000) + MAX_AGE })).toString('base64url');
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return { cookie: `${COOKIE}=${body}.${sign(body)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure}`, token: `${body}.${sign(body)}`, name: clean };
    },
    logout: () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
  };
}

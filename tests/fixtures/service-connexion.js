// SERVICE DE CONNEXION SIMULÉ — la VRAIE bibliothèque Supabase du site et la VRAIE fonction serveur « manage-users », avec un faux service
// d'identification qui suit les règles du vrai : un lien ne sert qu'UNE fois, le dernier envoyé remplace le précédent, il expire, l'ouvrir
// (GET /verify) le consomme, un mot de passe peut être refusé. Rien ne sort de la machine, aucun e-mail n'est envoyé.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

export const REF = 'tzjuptlzoywjeigmyfuj', SITE_LIENS = 'https://parc-pilot.fr';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', 'content-type': 'application/json' };

export class Service {
  constructor() { this.comptes = []; this.profils = []; this.liens = {}; this.jetons = {}; this.mails = []; this.journal = []; this.n = 0; this.compromis = []; this.coupe = false; }
  compte(email, profil, mdp = 'motdepasse-' + (++this.n)) { const c = { id: 'uid-' + (++this.n), email: email.toLowerCase(), mdp }; this.comptes.push(c); if (profil) this.profils.push({ id: c.id, email: c.email, ...profil }); return c; }
  par(email) { return this.comptes.find((c) => c.email === String(email).trim().toLowerCase()); }
  /** Un seul lien valable par compte : le dernier. */
  lien(email) { const c = this.par(email); Object.values(this.liens).forEach((l) => { if (l.id === c.id) l.mort = true; }); const t = 'hash' + (++this.n) + 'abc'; this.liens[t] = { id: c.id }; return t; }
  consommer(t) { const l = this.liens[t]; if (!l || l.mort) return null; l.mort = true; return this.session(this.comptes.find((c) => c.id === l.id)); }
  /** Jeton de la même forme que les vrais (compte et adresse lisibles dedans). */
  jeton(c) { const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); return b({ alg: 'ES256', typ: 'JWT' }) + '.' + b({ sub: c.id, email: c.email, exp: Math.floor(Date.now() / 1000) + 3600, n: ++this.n }) + '.' + b('signature'); }
  session(c) { const a = this.jeton(c), user = { id: c.id, email: c.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }; this.jetons[a] = c; return { access_token: a, refresh_token: 'r' + a, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }; }
  /** Adresse où le service renvoie le navigateur après GET /auth/v1/verify (ancien format de lien, et « Mot de passe oublié »). */
  ouvrir(url) {
    const u = new URL(url), s = this.consommer(u.searchParams.get('token')), vers = u.searchParams.get('redirect_to');
    if (!s) return vers + '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';
    return vers + '#access_token=' + s.access_token + '&expires_at=' + s.expires_at + '&expires_in=3600&refresh_token=' + s.refresh_token + '&sb=&token_type=bearer&type=recovery';
  }
  /** Ce que fait un antivirus de messagerie : il ouvre le lien avant le destinataire (sans rien taper ni cliquer dans la page). */
  scanner(url) { if (new URL(url).hostname === REF + '.supabase.co') this.ouvrir(url); }

  async brancher(context) {
    await context.route('**/*', async (r) => {
      const q = r.request(), u = new URL(q.url());
      if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return r.continue().catch(() => {});
      if (u.hostname !== REF + '.supabase.co' || this.coupe) return r.abort();
      const rep = (status, corps) => r.fulfill({ status, headers: H, body: JSON.stringify(corps) }).catch(() => {});
      if (q.method() === 'OPTIONS') return rep(200, {});
      const chemin = u.pathname, moi = this.jetons[(q.headers().authorization || '').replace('Bearer ', '')], corps = () => { try { return q.postDataJSON() || {}; } catch (e) { return {}; } };
      this.journal.push(q.method() + ' ' + chemin + u.search);
      if (chemin === '/auth/v1/verify') { const s = this.consommer(corps().token_hash); return s ? rep(200, s) : rep(403, { code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' }); }
      if (chemin === '/auth/v1/token') {
        if (u.searchParams.get('grant_type') !== 'password') { const c = this.jetons[String(corps().refresh_token || '').slice(1)]; return c ? rep(200, this.session(c)) : rep(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }); }
        const c = this.par(corps().email); return c && c.mdp === corps().password ? rep(200, this.session(c)) : rep(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      if (chemin === '/auth/v1/user') {
        if (!moi) return rep(403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
        if (q.method() === 'PUT') { const p = corps().password || ''; if (p.length < 8 || this.compromis.includes(p)) return rep(422, { code: 422, error_code: 'weak_password', msg: 'Password is known to be weak and easy to guess, please choose a different one.', weak_password: { reasons: ['pwned'] } }); if (p === moi.mdp) return rep(422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' }); moi.mdp = p; }
        return rep(200, this.session(moi).user);
      }
      if (chemin.startsWith('/auth/')) return rep(200, {});
      const t = chemin.split('/').pop(); if (chemin.includes('/rpc/')) return rep(200, t === 'fp_mes_societes' ? [] : 1); if (!moi) return rep(200, []);
      const p = this.profils.find((x) => x.id === moi.id);
      if (t === 'profiles') return rep(200, p ? [p] : []);
      if (t === 'app_settings' && p && p.societe) return rep(200, [{ id: p.societe, rev: 1, data: { societe: { nom: p.societe } } }]);
      return rep(200, []);
    });
  }

  /** La vraie fonction « manage-users », appelée par `qui`. L'e-mail « envoyé » est rangé dans this.mails. */
  async gestionComptes(info, qui, corps) {
    globalThis.SRV_COMPTES = this;
    if (!Service.fonction) {
      const faux = info.outputPath('faux.mjs'), copie = info.outputPath('manage-users.ts'), D = path.resolve('supabase/functions/manage-users'); writeFileSync(info.outputPath('package.json'), '{"type":"module"}'); writeFileSync(faux, FAUX);
      writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href)));
      globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://' + REF + '.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x', RESEND_API_KEY: 'r' })[k] }, serve: (f) => { Service.fonction = f; } }; await import(pathToFileURL(copie).href);
    }
    const vrai = globalThis.fetch; globalThis.fetch = async (u, o) => { this.mails.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({}) }; };
    try { const r = await Service.fonction(new Request('https://f.test/', { method: 'POST', headers: { authorization: 'Bearer ' + qui.id }, body: JSON.stringify(corps) })); return { s: r.status, ...(await r.json()) }; } finally { globalThis.fetch = vrai; }
  }
  /** Le lien du bouton dans le dernier e-mail envoyé. */
  dernierLien() { return this.mails.at(-1).html.match(/<a href="([^"]+)"/)[1].replace(/&amp;/g, '&'); }
}
const FAUX = `const S = () => globalThis.SRV_COMPTES;
export const createClient = (url) => ({ auth: { getUser: async (t) => ({ data: { user: S().comptes.find((c) => c.id === t) || null } }), admin: {
  createUser: async ({ email, password }) => (S().par(email) ? { data: {}, error: { message: 'deja' } } : { data: { user: S().compte(email, null, password) } }),
  generateLink: async ({ email, options }) => { const t = S().lien(email); return { data: { properties: { hashed_token: t, verification_type: 'recovery', action_link: url + '/auth/v1/verify?token=' + t + '&type=recovery&redirect_to=' + options.redirectTo } } }; } } },
  from(t) { const q = { f: [], un: false }, T = t === 'profiles' ? S().profils : [], p = { select: () => p, eq: (c, v) => { q.f.push((r) => r[c] === v); return p; }, maybeSingle: () => { q.un = true; return p; }, delete: () => p,
    update: (v) => { q.v = v; return p; }, upsert: async (v) => { T.push(v); return { error: null }; }, then: (a, b) => { const L = T.filter((r) => q.f.every((f) => f(r))); if (q.v) L.forEach((r) => Object.assign(r, q.v)); return Promise.resolve({ data: q.un ? L[0] || null : L, error: null }).then(a, b); } }; return p; } });`;

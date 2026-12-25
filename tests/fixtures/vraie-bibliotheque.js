// Vraie bibliothèque Supabase (celle du site), avec de faux serveurs d'identification et de données. Rien ne sort de la machine.
const REF = 'tzjuptlzoywjeigmyfuj', JETON = 'sb-' + REF + '-auth-token';
export async function vraieBibliotheque(context, o) {
  const etat = Object.assign({ tables: {}, auth: true, rest: true, journal: [], n: 0, profil: { is_admin: false, societe: 'SOC-A', role: 'admin' } }, o);
  const user = { id: 'uid-test', email: 'essai@exemple.test', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const session = () => { etat.n++; return { access_token: 'aaa.bbb.' + etat.n, refresh_token: 'r' + etat.n, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }; };
  etat.session = session;
  const depart = { ...session(), ...(o.expireDepuis ? { expires_at: Math.floor(Date.now() / 1000) - o.expireDepuis } : {}) };
  await context.addInitScript(({ JETON, depart, decalage, profil }) => {
    if (decalage) { const D = Date, n = D.now.bind(D); class F extends D { constructor(...a) { if (a.length) super(...a); else super(n() + decalage); } static now() { return n() + decalage; } } window.Date = F; }
    try { if (localStorage.getItem('sb-test-amorce')) return; localStorage.setItem('sb-test-amorce', '1'); localStorage.setItem(JETON, JSON.stringify(depart)); localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_last_uid', 'uid-test'); localStorage.setItem('fp_cache_uid', 'uid-test'); localStorage.setItem('fp_profile', JSON.stringify({ uid: 'uid-test', ...profil })); localStorage.setItem('fp_societe', profil.societe || 'SOC-A'); } catch (e) {}
  }, { JETON, depart, decalage: o.decalage || 0, profil: etat.profil });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', 'content-type': 'application/json' };
  await context.route('**/*', async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return r.continue().catch(() => {});
    if (u.hostname !== REF + '.supabase.co') return r.abort();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: H, body: '' });
    const chemin = u.pathname, rep = (status, corps) => r.fulfill({ status, headers: H, body: JSON.stringify(corps) }).catch(() => {});
    const anonyme = !/aaa\.bbb/.test(q.headers().authorization || '');
    etat.journal.push(q.method() + ' ' + chemin + (anonyme ? ' (anonyme)' : ''));
    if (etat.auth === 'muet' && chemin.startsWith('/auth/')) return;   /* ne répond jamais */ if (chemin.startsWith('/auth/')) {
      if (etat.auth === 'coupe') return r.abort(); if (etat.auth === '503') return rep(503, { message: 'unavailable' }); if (etat.auth === 'revoque' && chemin.endsWith('/token')) return rep(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
      if (chemin.endsWith('/token')) return rep(200, session());
      if (chemin.endsWith('/logout')) return rep(204, {});
      return rep(200, user);
    }
    if (etat.rest === 'coupe') return r.abort();
    const t = chemin.split('/').pop();
    if (chemin.includes('/rpc/')) return rep(200, 1);
    if (anonyme) return rep(200, []);
    if (t === 'profiles') return rep(200, [etat.profil]);
    const L = (etat.tables[t] || []).filter((l) => t !== 'app_settings' || !u.searchParams.get('id') || u.searchParams.get('id') === 'eq.' + l.id);
    if (q.method() === 'GET') return rep(200, L);
    if (q.method() === 'PATCH') { const v = q.postDataJSON(); L.forEach((l) => Object.assign(l, v)); return rep(200, L); }
    return rep(201, []);
  });
  return etat;
}

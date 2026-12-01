#!/usr/bin/env node
/* FP.notifCounts + FP.applyNotifBadges (app.js) — version détaillée des pastilles « Suivi & alertes ».
 * aTraiter = relances + à compléter + à vérifier ; nouveautés = point (jamais additionnées).
 * node tests/unit/notif-counts.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function block(sig) { const s = app.indexOf(sig); assert.ok(s > 0, 'introuvable: ' + sig); const e = app.indexOf('\n};', s) + 3; return app.slice(s, e); }
const code = block('FP.notifCounts = function ()') + '\n' + block('FP.applyNotifBadges = function ()');

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

function mk({ relances = 0, aVerifier = 0, aCompleter = 0, nouveautes = 0, sin = 0 }) {
  const FP = {
    relances: { count: () => relances },
    notifCountsCache: { get: () => ({ aVerifier, aCompleter }) },
    _notifNouveautes: nouveautes,
    declCondSinCount: sin,
    reapplyNavBadges: () => {},
  };
  // eslint-disable-next-line no-new-func
  new Function('FP', code)(FP);
  return FP;
}

t('notifCounts : aTraiter = relances + à compléter + à vérifier', () => {
  const FP = mk({ relances: 28, aCompleter: 3, aVerifier: 2, nouveautes: 5 });
  const c = FP.notifCounts();
  assert.equal(c.aTraiter, 33); assert.equal(c.relances, 28); assert.equal(c.aCompleter, 3); assert.equal(c.aVerifier, 2);
  assert.equal(c.nouveautes, 5); // nouveautés NON additionnées
});

t('applyNotifBadges : travail > 0 → NOMBRE sur Suivi & alertes', () => {
  const FP = mk({ relances: 28, aCompleter: 3, aVerifier: 2, nouveautes: 5, sin: 4 });
  FP.applyNotifBadges();
  const n = FP._navBadgeVals['notifications.html'];
  assert.equal(n[0], 33); assert.equal(n[2], 'num');
  const s = FP._navBadgeVals['sinistres.html'];
  assert.equal(s[0], 4); assert.equal(s[2], 'num');
  const sub = FP._subnavBadgeVals['notifications.html'];
  assert.deepEqual(sub, { relances: 28, complet: 3, averifier: 2 });
});

t('applyNotifBadges : rien à traiter mais nouveautés → POINT', () => {
  const FP = mk({ relances: 0, aCompleter: 0, aVerifier: 0, nouveautes: 2 });
  FP.applyNotifBadges();
  const n = FP._navBadgeVals['notifications.html'];
  assert.equal(n[0], 1); assert.equal(n[2], 'dot');
});

t('applyNotifBadges : rien du tout → aucune pastille (0)', () => {
  const FP = mk({});
  FP.applyNotifBadges();
  assert.equal(FP._navBadgeVals['notifications.html'][0], 0);
  assert.equal(FP._navBadgeVals['sinistres.html'][0], 0);
});

t('applyNotifBadges : sinistres = déclarations en attente (nombre)', () => {
  const FP = mk({ sin: 1 });
  FP.applyNotifBadges();
  assert.equal(FP._navBadgeVals['sinistres.html'][0], 1);
  assert.equal(FP._navBadgeVals['sinistres.html'][2], 'num');
});

console.log(`\n${ok}/${ok + ko} OK`);
process.exit(ko ? 1 : 0);

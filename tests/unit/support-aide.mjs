#!/usr/bin/env node
/* FP.support (app.js) — helpers purs du module Support « Aide & questions ».
 * Réf, libellé de statut, non-lus client/support, « à traiter ». node tests/unit/support-aide.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const start = app.indexOf('FP.support = {');
assert.ok(start > 0, 'FP.support introuvable');
const end = app.indexOf('\n};\n', start) + 3;
const block = app.slice(start, end);
const FP = { norm: s => String(s == null ? '' : s).toLowerCase() };
// eslint-disable-next-line no-new-func
new Function('FP', block)(FP);
const S = FP.support;

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

t('ref : #AQ- + 6 hex MAJ depuis l’id', () => { assert.equal(S.ref({ id: '3f9c2a7b-0000-0000-0000-000000000000' }), '#AQ-3F9C2A'); });
t('catLabel', () => { assert.equal(S.catLabel('probleme'), 'Problème technique'); assert.equal(S.catLabel('question'), 'Question'); });
t('statutLabel (dont legacy ouvert/clos)', () => {
  assert.equal(S.statutLabel('nouveau'), 'Nouveau'); assert.equal(S.statutLabel('en_cours'), 'En cours');
  assert.equal(S.statutLabel('repondu'), 'Répondu'); assert.equal(S.statutLabel('resolu'), 'Résolu');
  assert.equal(S.statutLabel('ouvert'), 'Nouveau'); assert.equal(S.statutLabel('clos'), 'Résolu');
});

// --- non-lu côté CLIENT : le support a répondu et le client n'a pas revu depuis ---
t('unreadClient : réponse support non vue → true', () => {
  assert.equal(S.unreadClient({ last_msg_role: 'support', last_msg_at: '2026-12-01T12:00:00Z', vu_client_at: null }), true);
});
t('unreadClient : réponse support déjà vue → false', () => {
  assert.equal(S.unreadClient({ last_msg_role: 'support', last_msg_at: '2026-12-01T12:00:00Z', vu_client_at: '2026-12-01T12:05:00Z' }), false);
});
t('unreadClient : dernier message = client → false (rien à lire)', () => {
  assert.equal(S.unreadClient({ last_msg_role: 'client', last_msg_at: '2026-12-01T12:00:00Z', vu_client_at: null }), false);
});

// --- « à traiter » côté SUPPORT ---
t('aTraiterSupport : nouveau → true', () => { assert.equal(S.aTraiterSupport({ statut: 'nouveau' }), true); });
t('aTraiterSupport : client a répondu (en_cours) → true', () => { assert.equal(S.aTraiterSupport({ statut: 'en_cours', last_msg_role: 'client' }), true); });
t('aTraiterSupport : résolu → false', () => { assert.equal(S.aTraiterSupport({ statut: 'resolu', last_msg_role: 'client' }), false); });
t('aTraiterSupport : répondu par support → false', () => { assert.equal(S.aTraiterSupport({ statut: 'repondu', last_msg_role: 'support' }), false); });

// --- non-lu côté SUPPORT ---
t('unreadSupport : nouvelle demande non vue → true', () => {
  assert.equal(S.unreadSupport({ statut: 'nouveau', last_msg_role: 'client', last_msg_at: '2026-12-01T10:00:00Z', vu_support_at: null }), true);
});
t('unreadSupport : déjà vue → false', () => {
  assert.equal(S.unreadSupport({ statut: 'nouveau', last_msg_role: 'client', last_msg_at: '2026-12-01T10:00:00Z', vu_support_at: '2026-12-01T10:30:00Z' }), false);
});
t('unreadSupport : résolu → false', () => {
  assert.equal(S.unreadSupport({ statut: 'resolu', last_msg_role: 'client', last_msg_at: '2026-12-01T10:00:00Z', vu_support_at: null }), false);
});

console.log(`\n${ok}/${ok + ko} OK`);
process.exit(ko ? 1 : 0);

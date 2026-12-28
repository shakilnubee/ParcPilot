#!/usr/bin/env node
/* Relecture 3 de l'audit du 28/12, sinistres : ce que porte un dossier (assurance, statut, étapes, étiquettes) se déplace d'un bloc.
 * Séquences aléatoires à graine fixe + cas relevés. Tout est inventé. Lancer : node tests/unit/audit-28-12-o.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const de = app.indexOf('FP.sinistreStatutOf = '), fin = app.indexOf('// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES', de); assert.ok(de > 0 && fin > de);
const COLS = ['sinistreGroupes', 'sinistreStage', 'sinistreDocSub', 'sinistreAssurance', 'sinistreStatut', 'sinistreEtapeIgnore', 'sinistreDocCat'];
let R = {}, F = [], enregistre = {}, ko = 0; const copie = (x) => JSON.parse(JSON.stringify(x));
globalThis.window = { FP_DATA: { get factures() { return F; } } };
// Même règle que la base : une liste ne passe jamais de plusieurs éléments à zéro en un seul enregistrement.
const save = (s) => { COLS.forEach((c) => { const n = (o) => Object.keys((o || {})[c] || {}).length; assert.ok(!(n(enregistre) > 1 && !n(s)), 'anti-vidage : ' + c); }); enregistre = copie(s); };
const FP = new Function('FP', app.slice(de, fin) + '\nreturn FP;')({ settings: { get: () => R, save } }), D = FP.sinistreDossier;
const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };
const depart = (r, n = 4) => { R = { ...Object.fromEntries(COLS.map((c) => [c, {}])), ...copie(r) }; enregistre = copie(R); F = Array.from({ length: n }, (_, i) => ({ id: 's' + (i + 1), type: 'sinistre', montantTTC: 1000 })); };
const cle = (id) => R.sinistreGroupes[id] || id, attendu = () => FP.sinistresARecevoir(F).total, etat = () => copie(Object.fromEntries(COLS.map((c) => [c, Object.fromEntries(Object.entries(R[c]).sort())])));
const A = { numeroDossier: 'A', decisionStatut: 'accord', pecConfirmee: 900 }, B = { numeroDossier: 'B', decisionStatut: 'accord', pecConfirmee: 400, versements: [{ montant: 150 }] };

t('9. « Remboursé » à la main associé à un accord sans statut : les 900 € restent attendus, et tout revient en détachant', () => {
  for (const [cible, membre, garder] of [['s2', 's1'], ['s1', 's2', 'autre']]) {
    depart({ sinistreStatut: { s1: 'rembourse' }, sinistreAssurance: { s2: A } }, 2); const avant = etat(); assert.equal(attendu(), 900);
    const g = D.associer(cible, membre, garder); assert.equal(attendu(), 900); assert.deepEqual(D.aCote(R, g), ['s1']); assert.equal(FP.sinistreStatutOf(F[0]), '', 'statut mis de côté : ne compte pas');
    D.detacher(membre); assert.deepEqual(etat(), avant);
  }
  // déjà enregistré ainsi par la version en ligne
  depart({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { s1: 'rembourse' }, sinistreAssurance: { grp_1: A } }, 2); assert.equal(attendu(), 900);
});
t('10. Le dossier actif s’en va : celui qui était de côté compte de nouveau', () => {
  depart({ sinistreAssurance: { s1: A, s2: B } }, 3);
  let g = D.associer('s1', 's3'); assert.equal(attendu(), 1150); g = D.associer(g, 's2', 'autre'); assert.equal(attendu(), 250); assert.deepEqual(D.aCote(R, g), ['s1']);
  D.detacher('s2'); assert.equal(attendu(), 1150); assert.equal(FP.resteChargeSinistre(F), 1700); assert.equal(R.sinistreAssurance[g].pecConfirmee, 900);
  depart({ sinistreAssurance: { s1: A, s2: B, s3: { pecConfirmee: 70 } } }, 3); g = D.associer(D.associer('s1', 's2'), 's3'); assert.deepEqual(D.aChoisir('s1'), ['s2', 's3']); assert.deepEqual(D.aChoisir('s2'), []);
  D.detacher('s1', 's3'); assert.equal(R.sinistreAssurance[g].pecConfirmee, 70);
});
t('11. Statuts sans dossier d’assurance : aucun n’est écrasé, étiquettes et étapes suivent', () => {
  depart({ sinistreStatut: { s1: 'attente', s2: 'rembourse' }, sinistreDocCat: { s1: { u: 'x' } }, sinistreEtapeIgnore: { s2: { facture: {} } } }, 2); const avant = etat();
  for (const garder of [undefined, 'autre']) for (const part of ['s1', 's2']) { D.associer('s1', 's2', garder); D.detacher(part); assert.deepEqual(etat(), avant); }
  depart({ sinistreStatut: { s1: 'attente', s2: 'attente' } }, 2); D.associer('s1', 's2'); R.sinistreAssurance[cle('s1')].pecConfirmee = 400;
  D.detacher('s1'); assert.equal(R.sinistreAssurance.s2.pecConfirmee, 400, 'dossier rempli dans l’incident : il reste à l’incident'); assert.deepEqual(etat().sinistreStatut, { s1: 'attente', s2: 'attente' });
});
t('15. Facture supprimée ailleurs : un dossier n’est jamais rangé dessous', () => {
  depart({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreAssurance: { grp_1: { ...B, ligneOrigine: 's2' }, s3: A } }, 3); F = F.filter((f) => f.id !== 's2');
  const g = D.associer('grp_1', 's3', 'autre'); assert.equal(attendu(), 900); assert.deepEqual(D.aCote(R, g), ['s1']); assert.equal(R.sinistreAssurance.s1.pecConfirmee, 400);
  depart({ sinistreAssurance: { s2: B } }, 3); D.associer(D.associer('s1', 's2'), 's3'); assert.equal(D.perdu('s2'), ''); F = F.filter((f) => f.id !== 's2'); D.oublier('s2'); assert.equal(attendu(), 250, 'l’accord reste à l’incident'); assert.equal(R.sinistreGroupes.s2, undefined);
});
t('13. « Refusé » choisi après un versement tient ; sans ce choix, l’argent reçu contredit toujours l’ancien refus', () => {
  for (const pec of [undefined, 400]) { const d = { versements: [{ montant: 150 }], ...(pec ? { pecConfirmee: pec } : {}) };
    depart({ sinistreStatut: { s1: 'refuse' }, sinistreAssurance: { s1: { ...d, refusChoisi: true } } }, 1); let f = FP.sinistreFin('s1', F); assert.deepEqual([f.suivi, f.enAttente, attendu(), f.resteChargePrev], ['refuse', false, 0, pec ? 600 : 850]);
    depart({ sinistreStatut: { s1: 'refuse' }, sinistreAssurance: { s1: d } }, 1); f = FP.sinistreFin('s1', F); assert.deepEqual([f.suivi, f.resteChargePrev], [pec ? 'partiel' : 'rembourse', pec ? 600 : 850]); }
});

// ── Contre-vérification ──
t('« En attente » d’une facture reste repris par un incident sans statut ; un statut décidé à la main ne l’est pas', () => {
  for (const repere of [{}, { ligneOrigine: 's1' }]) for (const [st, suivi, inconnus] of [['attente', 'attente', 1], ['rembourse', '', 0], ['refuse', '', 0], ['pec', '', 0]]) {
    depart({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { s2: st }, sinistreAssurance: { grp_1: { numeroDossier: 'REF', ...repere } } }, 2);
    const f = FP.sinistreFin('grp_1', F), a = FP.sinistresARecevoir(F); assert.deepEqual([f.suivi, a.inconnus, a.total], [suivi, inconnus, inconnus ? null : 0], st); if (st === 'attente') assert.equal(FP.sinistreStatutOf(F[1]), 'attente');
  }
  depart({ sinistreStatut: { s2: 'attente' }, sinistreAssurance: { s1: { numeroDossier: 'REF' } } }, 2); const avant = etat(); assert.equal(attendu(), null); D.associer('s1', 's2'); assert.equal(attendu(), null, '« À déterminer » reste'); D.detacher('s2'); assert.deepEqual(etat(), avant);
});
t('Quand demander : jamais pour deux statuts identiques sans dossier, toujours entre un suivi ouvert et un statut final mis à la main', () => {
  const q = (st, ass = {}, stage = {}) => { depart({ sinistreStatut: st, sinistreAssurance: ass, sinistreStage: stage }, 2); const r = D.aDemander('s1', 's2'); assert.equal(D.aDemander('s2', 's1'), r); return r; };
  for (const x of ['rembourse', 'refuse', 'pec', 'attente']) assert.equal(q({ s1: x, s2: x }), false, x);
  assert.equal(q({ s1: 'rembourse', s2: 'refuse' }), true); assert.equal(q({ s1: 'rembourse' }, { s2: A }), true); assert.equal(q({ s1: 'rembourse', s2: 'rembourse' }, { s1: A }), true); assert.equal(q({}, { s1: A, s2: B }), true);
  for (const x of ['rembourse', 'refuse', 'pec', 'paye-garage']) { assert.equal(q({ s1: 'attente', s2: x }), true, x); assert.equal(q({ s2: x }), true, 'sans statut, avec un coût'); assert.equal(q({ s2: x }, {}, { s1: 'devis' }), false, 'un devis ne coûte rien'); }
  assert.equal(q({ s1: 'attente' }), false); assert.equal(q({ s1: 'attente', s2: 'attente' }, { s2: A }), false);
});
t('Deux « Remboursé » à la main réunis : rien à signaler comme mis de côté, et chacun retrouve le sien', () => {
  depart({ sinistreStatut: { s1: 'rembourse', s2: 'rembourse' } }, 2); const avant = etat(), g = D.associer('s1', 's2'); assert.deepEqual(D.aMontrer(R, g), []); D.detacher('s1'); assert.deepEqual(etat(), avant);
});
t('Suivi ouvert gardé face à un « Remboursé » à la main : le coût reste à charge, même après d’autres gestes, et tout revient en détachant', () => {
  for (const st of ['attente', '']) for (const part of ['s1', 's2']) for (const [cle1, m, garder] of [['s1', 's2', true], ['s2', 's1', 'autre']]) {
    depart({ sinistreStatut: { ...(st ? { s1: st } : {}), s2: 'rembourse', s3: 'attente' } }, 3); const avant = etat(); assert.equal(FP.resteChargeSinistre(F), 2000);
    const g = D.associer(cle1, m, garder); assert.equal(FP.resteChargeSinistre(F), 3000); assert.deepEqual(D.aMontrer(R, g), ['s2']);
    D.associer(g, 's3'); assert.equal(FP.resteChargeSinistre(F), 3000, 'le choix tient'); D.detacher('s3'); assert.equal(FP.resteChargeSinistre(F), 3000); assert.equal(cle('s1'), cle('s2'));
    D.detacher(part); assert.deepEqual(etat(), avant);
    const h = D.associer(cle1, m, garder); D.reprendre(h, 's2'); assert.equal(FP.sinistreFin(h, F).suivi, 'rembourse'); D.detacher(part); assert.deepEqual(etat(), avant);
  }
  depart({ sinistreStatut: { s1: 'attente', s2: 'rembourse' } }, 2); const avant = etat(); D.associer('s1', 's2', 'autre'); assert.equal(FP.resteChargeSinistre(F), 0); D.detacher('s1'); assert.deepEqual(etat(), avant);
});
t('Facture supprimée puis restaurée : elle retrouve son dossier, qui n’a compté nulle part entre-temps', () => {
  depart({ sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: A }, sinistreDocCat: { s1: { u: 'x' } }, sinistreStage: { s1: 'facture' } }, 2); const avant = etat(), f = F[0]; assert.equal(D.perdu('s1'), 's1');
  F = F.slice(1); D.oublier('s1'); assert.equal(attendu(), 0); assert.equal(FP.resteChargeSinistre(F), 1000); F.push(f); assert.deepEqual(etat(), avant); assert.equal(attendu(), 900);
});

// ── Séquences aléatoires ──
let g0 = 20261228, u = 0; const h = (n) => { g0 = (g0 + 0x6D2B79F5) | 0; let x = Math.imul(g0 ^ (g0 >>> 15), 1 | g0); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) % n; };
Math.random = () => (u++ % 1000) / 1000;   // identifiants de groupe toujours différents
const bloc = (k) => JSON.stringify([Object.fromEntries(Object.entries(R.sinistreAssurance[k] || {}).filter(([c]) => !/^(ligne|ouvert)/.test(c))), R.sinistreStatut[k] || '', R.sinistreEtapeIgnore[k] || {}, R.sinistreDocCat[k] || {}]);
const VIDE = '[{},"",{},{}]', ATT = '[{},"attente",{},{}]';
const cles = () => [...new Set(COLS.slice(3).flatMap((c) => Object.keys(R[c])))], blocs = () => cles().map(bloc).filter((x) => x !== VIDE).sort();
const decides = (l) => l.filter((x) => x !== ATT).map((x) => x.replace(',"attente",', ',"",')).sort();   // « En attente » n'affirme rien : compté à la fin
// Argent attendu recalculé à part, à partir du seul bloc qui compte.
const argent = () => [...new Set(F.map((f) => cle(f.id)))].reduce((s, k) => { const a = R.sinistreAssurance[k] || {}, st = R.sinistreStatut[k] || '', v = (a.versements || []).reduce((x, y) => x + y.montant, 0); return s + (a.pecConfirmee && !(st === 'rembourse' && !v) && st !== 'refuse' ? a.pecConfirmee - v : 0); }, 0);
for (const ancien of [false, true]) t('Séquences aléatoires' + (ancien ? ', incident déjà regroupé par la version en ligne' : '') + ' (associer, détacher, reprendre, saisir, supprimer, restaurer sur 4 sinistres) : rien de perdu ni compté deux fois', () => {
  const vus = {};
  for (let essai = 0; essai < 6000; essai++) {
    const r = Object.fromEntries(COLS.map((c) => [c, {}]));
    for (let i = 1; i <= 4; i++) { const k = 's' + i, st = ['', 'attente', 'attente', 'attente', 'attente', 'rembourse', 'refuse', 'pec'][h(8)];
      if (st) r.sinistreStatut[k] = st;
      if (!h(3)) r.sinistreAssurance[k] = { numeroDossier: 'N' + i, pecConfirmee: 100 * i + 7, ...(st !== 'refuse' && h(2) ? { versements: [{ montant: 10 + i }] } : {}) };
      if (!h(4)) r.sinistreDocCat[k] = { u: 'c' + i }; if (!h(5)) r.sinistreEtapeIgnore[k] = { facture: { n: i } }; if (h(2)) r.sinistreDocSub['d' + i] = 'sin:' + k; }
    if (ancien) for (let i = 1; i <= 2 + h(3); i++) { r.sinistreGroupes['s' + i] = 'grp_a'; if (i === 1) COLS.slice(3).forEach((c) => { if (r[c].s1) { r[c].grp_a = r[c].s1; delete r[c].s1; } }); }   // l'ancien code laissait les autres dossiers sous leur ligne, sans repère
    depart(r); const journal = [JSON.stringify(r)], poubelle = {}; let n = 0, supprime = false;
    try {
      for (let o = 0; o < 14; o++) {
        const x = 's' + (1 + h(4)), y = 's' + (1 + h(4)), geste = ['associer', 'associer', 'detacher', 'detacher', 'reprendre', 'saisir', 'supprimer', 'restaurer'][h(8)], avant = blocs(), etatAvant = etat(); let veut = avant;
        if (geste === 'restaurer') {   // depuis la Corbeille : la facture revient, rien d'autre
          const k = Object.keys(poubelle)[0]; if (!k) continue; journal.push([geste, k]); F.push({ id: k, type: 'sinistre', montantTTC: 1000 }); assert.ok(!poubelle[k] || '' + decides([bloc(cle(k))]) === '' + decides([poubelle[k]]), 'dossier non rendu'); delete poubelle[k]; vus[geste] = (vus[geste] || 0) + 1; assert.equal(attendu() || 0, argent()); continue; }
        if (![x, y].every((i) => F.some((f) => f.id === i))) continue;
        if (geste === 'associer') {
          if (cle(x) === cle(y)) continue; const seuls = cle(x) === x && cle(y) === y, garder = D.aDemander(cle(x), cle(y)) ? [true, 'autre'][h(2)] : undefined; journal.push([geste, cle(x), y, garder]);
          const ok = D.associer(cle(x), y, garder); assert.ok(ok || ancien, 'association refusée'); if (ok) assert.equal(cle(x), cle(y));
          if (seuls && h(2)) { D.detacher(h(2) ? x : y); assert.deepEqual(etat(), etatAvant, 'détacher n’annule pas associer'); continue; }
        } else if (geste === 'detacher') { if (cle(x) === x) continue; journal.push([geste, x]); const ok = D.detacher(x, y); assert.ok(ok || ancien); if (ok) assert.equal(cle(x), x); }
        else if (geste === 'reprendre') { const c = D.aCote(R, cle(x)); if (!c.length) continue; const actif = D.aDossier(R, cle(x)) && F.map((f) => f.id).find((i) => cle(i) === cle(x) && i === (R.sinistreAssurance[cle(x)] || {}).ligneOrigine); journal.push([geste, x, c[0]]); D.reprendre(cle(x), c[0]); assert.ok(D.aCote(R, cle(x)).length === c.length || !actif);
          if (actif) { D.reprendre(cle(x), actif); assert.deepEqual(etat(), etatAvant, 'reprendre deux fois'); } }
        else if (geste === 'saisir') { if (D.aDossier(R, cle(x))) continue; journal.push([geste, x]); (R.sinistreAssurance[cle(x)] = R.sinistreAssurance[cle(x)] || {}).pecConfirmee = 5000 + ++n; FP.settings.save(R); veut = blocs(); }
        else { if (h(4)) continue; journal.push([geste, x]); const p = D.perdu(x); poubelle[x] = p && bloc(p); F = F.filter((f) => f.id !== x); D.oublier(x, y); supprime = true; if (!ancien) assert.equal(R.sinistreGroupes[x], undefined); }
        vus[geste] = (vus[geste] || 0) + 1;
        assert.deepEqual(decides(blocs()), decides(veut), 'dossier perdu, modifié ou en double');
        F.forEach((f) => { const k = cle(f.id); if (k !== f.id && !ancien) { assert.ok(D.aDossier(R, k) || R.sinistreAssurance[k]?.ouvertChoisi || !D.aCote(R, k).length, 'un dossier de côté, aucun qui compte'); assert.ok(F.filter((z) => cle(z.id) === k).length > 1, 'groupe d’une seule facture'); } });
        cles().forEach((k) => { if (bloc(k) === VIDE || (ancien && !R.sinistreAssurance[k]) || Object.keys(poubelle).some((p) => p === k || cle(p) === k)) return; const L = F.filter((f) => cle(f.id) === k); assert.ok(L.length || (F.some((f) => f.id === k) && (!D.aDossier(R, k) || D.aCote(R, cle(k)).includes(k))), 'dossier invisible : ' + k); });
        Object.values(R.sinistreDocSub).forEach((v) => { const k = v.slice(4); if (!supprime) assert.ok(F.some((f) => f.id === k || cle(f.id) === k), 'photo invisible'); });
        assert.equal(attendu() || 0, argent(), 'argent attendu');
      }
      if (!supprime && !ancien) { F.forEach((f) => { if (cle(f.id) !== f.id) D.detacher(f.id); }); const sans = (m) => F.filter((f) => !m[f.id]).length; assert.deepEqual(R.sinistreGroupes, {}); assert.ok(sans(R.sinistreStatut) <= sans(r.sinistreStatut), 'statut « En attente » perdu'); }
    } catch (x) { throw new Error(x.message + '\n     essai ' + essai + ' : ' + journal.map((j) => JSON.stringify(j)).join(' → ')); }
  }
  assert.ok(Object.keys(vus).length === 6 && Object.values(vus).every((v) => v > 500), JSON.stringify(vus)); console.log('     ' + JSON.stringify(vus));
});
if (ko) process.exit(1);

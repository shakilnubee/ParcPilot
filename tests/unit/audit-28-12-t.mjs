#!/usr/bin/env node
/* Date propre au sinistre (décision du propriétaire) : la date saisie, sinon le document le plus ancien « à confirmer ». Elle suit l'incident
 * (associer, détacher, supprimer) sans jamais compter comme un dossier d'assurance. Tout est inventé. Lancer : node tests/unit/audit-28-12-t.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const de = app.indexOf('FP.sinistreStatutOf = '), fin = app.indexOf('FP.factureTypeLabel =', de); assert.ok(de > 0 && fin > de);
const COLS = ['sinistreGroupes', 'sinistreStage', 'sinistreDocSub', 'sinistreAssurance', 'sinistreStatut', 'sinistreEtapeIgnore', 'sinistreDocCat', 'sinistreDates'];
let R = {}, F = [], ko = 0; const copie = (x) => JSON.parse(JSON.stringify(x));
globalThis.window = { FP_DATA: { get factures() { return F; } } };
const HIST = (immat, d) => (d < '2026-11-10' ? { statut: 'certain', key: 'ana', nom: 'Ana' } : { statut: 'certain', key: 'bob', nom: 'Bob' });
const FP = new Function('FP', app.slice(de, fin) + '\nreturn FP;')({ settings: { get: () => R, save() {} }, condGroupKey: (n) => n.toLowerCase(), normImmat: (p) => p, conducteurHistoriqueVeh: HIST }), D = FP.sinistreDossier;
const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };
const depart = (r = {}, n = 4) => { R = { ...Object.fromEntries(COLS.map((c) => [c, {}])), ...copie(r) }; F = Array.from({ length: n }, (_, i) => ({ id: 's' + (i + 1), type: 'sinistre', vehiculeImmat: 'ZZ-101-ZZ', montantTTC: 1000, date: '2026-12-0' + (i + 1) })); };
const cle = (id) => R.sinistreGroupes[id] || id, lire = (id) => FP.sinistreDate(cle(id)), dit = (id) => lire(id).date + (lire(id).aConfirmer ? ' ?' : '');
const D1 = '2026-11-01', D2 = '2026-11-20', D3 = '2026-10-15', A = { numeroDossier: 'REF-A', pecConfirmee: 900 }, B = { numeroDossier: 'REF-B', pecConfirmee: 400 };

t('sans date saisie : le document le plus ancien, « à confirmer » ; saisie : elle seule compte, sans toucher les factures', () => {
  depart({ sinistreGroupes: { s1: 'grp_1', s3: 'grp_1' } }); assert.equal(dit('s3'), '2026-12-01 ?'); assert.equal(dit('s2'), '2026-12-02 ?');
  D.dater(R, 'grp_1', D1); assert.equal(dit('s1'), D1); assert.equal(dit('s3'), D1); assert.deepEqual(F.map((f) => f.date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  D.dater(R, 'grp_1', ''); assert.equal(dit('s1'), '2026-12-01 ?'); assert.deepEqual(R.sinistreDates, {});
});
t('le conducteur est celui de la date du sinistre ; un conducteur confirmé reste prioritaire', () => {
  depart({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' } }, 2); F[0].date = '2026-11-05'; const nom = () => [FP.sinistreConducteur(F[1]).nom, FP.sinistreConducteur(FP.sinistresDossiers([...F])[0]).nom, FP.sinistresDeConducteur('ana', [...F]).length];
  assert.deepEqual(nom(), ['Ana', 'Ana', 1]); D.dater(R, 'grp_1', D2); assert.deepEqual(nom(), ['Bob', 'Bob', 0]);
  R.sinistreAssurance.grp_1 = { conducteur: 'Ana' }; assert.deepEqual(nom(), ['Ana', 'Ana', 1]);
});
t('la date seule n’est pas un dossier : ni question, ni dossier « de côté », ni perte annoncée', () => {
  depart({ sinistreStatut: { s1: 'attente', s2: 'attente' } }, 2); D.dater(R, 's1', D1); assert.equal(D.aDossier(R, 's1'), false); assert.equal(D.perdu('s1'), ''); assert.equal(D.aDemander('s1', 's2'), false);
  R.sinistreStatut = { s1: 'rembourse', s2: 'rembourse' }; const g = D.associer('s1', 's2'); assert.deepEqual(D.aCote(R, g).filter((x) => D.aMontrer(R, g).includes(x)), []);
});
t('associer : la seule date saisie est gardée, quel que soit le sens ; détacher rend à chacun la sienne', () => {
  for (const [a, b] of [['s1', 's2'], ['s2', 's1']]) for (const [garder, ass] of [[undefined, {}], ['autre', { s1: A, s2: B }], [true, { s1: A, s2: B }], [undefined, { s2: B }]]) for (const part of ['s1', 's2']) {
    depart({ sinistreAssurance: ass }, 2); D.dater(R, 's1', D1); const avant = copie([R.sinistreAssurance, R.sinistreDates]), ctx = JSON.stringify([a, garder, ass, part]);
    assert.equal(D.deuxDates(a, b), null); D.associer(a, b, garder); assert.equal(dit('s1'), D1, ctx); assert.equal(dit('s2'), D1, ctx);
    D.detacher(part); assert.deepEqual([R.sinistreAssurance, R.sinistreDates], avant, ctx);
  }
});
t('deux dates différentes : on demande ; la réponse compte, l’autre revient au détachement', () => {
  for (const [choix, vu] of [[undefined, D1], ['autre', D2]]) for (const part of ['s1', 's2']) {
    depart({}, 2); D.dater(R, 's1', D1); D.dater(R, 's2', D2); assert.deepEqual(D.deuxDates('s1', 's2'), [D1, D2]);
    D.associer('s1', 's2', undefined, choix); assert.equal(dit('s1'), vu); D.detacher(part); assert.deepEqual([dit('s1'), dit('s2')], [D1, D2]);
  }
  depart({}, 2); D.dater(R, 's1', D1); D.dater(R, 's2', D1); assert.equal(D.deuxDates('s1', 's2'), null, 'la même date : rien à demander');
});
t('date saisie dans l’incident regroupé, portée par aucun document : elle est à tous ; portée par un seul : elle part avec lui, les autres ne l’ont jamais', () => {
  depart({ sinistreAssurance: { s1: A } }, 3); let g = D.associer(D.associer('s1', 's2'), 's3'); D.dater(R, g, D3); D.detacher('s2'); assert.deepEqual([dit('s1'), dit('s2'), dit('s3')], [D3, D3, D3]);
  depart({}, 3); D.dater(R, 's2', D2); g = D.associer(D.associer('s1', 's2'), 's3'); assert.equal(dit('s1'), D2); D.detacher('s3'); D.detacher('s2'); assert.deepEqual([dit('s1'), dit('s2'), dit('s3')], ['2026-12-01 ?', D2, '2026-12-03 ?'], 's1 jamais daté : à confirmer');
});
t('date de l’incident corrigée ou effacée : la facture qui portait l’ancienne suit, les autres dates restent', () => {
  depart({}, 2); D.dater(R, 's1', D1); let g = D.associer('s1', 's2'); D.dater(R, g, D3); D.detacher('s1'); assert.deepEqual([dit('s1'), dit('s2')], [D3, '2026-12-02 ?']);
  depart({}, 2); D.dater(R, 's1', D1); D.dater(R, 's2', D2); g = D.associer('s1', 's2'); D.dater(R, g, D3); D.detacher('s1'); assert.deepEqual([dit('s1'), dit('s2')], [D3, D2]);
  depart({}, 2); D.dater(R, 's1', D1); g = D.associer('s1', 's2'); D.dater(R, g, ''); assert.deepEqual([dit('s1'), R.sinistreDates], ['2026-12-01 ?', {}]);
});
t('deux groupes réunis : la date écartée revient à ses factures', () => {
  depart(); const g = D.associer('s1', 's2'), h = D.associer('s3', 's4'); D.dater(R, g, D1); D.dater(R, h, D2); assert.deepEqual(D.deuxDates(g, 's3') || D.deuxDates(g, h), [D1, D2]);
  D.associer(g, 's3', undefined, 'autre'); assert.equal(dit('s1'), D2); D.detacher('s1'); assert.equal(dit('s1'), D1); assert.equal(dit('s2'), D2); D.detacher('s3'); assert.equal(dit('s3'), D2);
});
t('deux groupes créés dans la même milliseconde ne se confondent pas', () => {
  const heure = Date.now, hasard = Math.random; let i = 0; Date.now = () => 1798700000000; Math.random = () => [0.12311, 0.12347][i++ % 2];
  try { depart(); assert.notEqual(D.associer('s1', 's2'), D.associer('s3', 's4')); } finally { Date.now = heure; Math.random = hasard; }
});
t('facture supprimée : la date reste à l’incident, et la facture restaurée retrouve la sienne', () => {
  depart({ sinistreAssurance: { s1: A } }, 2); D.dater(R, 's1', D1); D.associer('s1', 's2'); const x = F.shift(); D.oublier('s1'); assert.equal(dit('s2'), D1); F.push(x); assert.equal(dit('s1'), D1);
  depart({ sinistreAssurance: { s1: A } }, 2); const g = D.associer('s1', 's2'); D.dater(R, g, D3); F.shift(); D.oublier('s1'); assert.equal(dit('s2'), D3); assert.equal(D.date(R, 's1'), D3, 'restaurée : même accident, même date');
});
t('séquences au hasard (graine fixe) : avec ou sans dates, le reste des dossiers est exactement le même', () => {
  const horloge = Date.now, hasard = Math.random; let gr = 7; const alea = (n) => { gr = (gr * 1103515245 + 12345) % 2147483648; return Math.floor(gr / 65536) % n; };
  try {
    for (let i = 0; i < 1500; i++) {
      const ass = {}, st = {}; ['s1', 's2', 's3', 's4'].forEach((k) => { if (alea(3) === 0) ass[k] = { numeroDossier: 'N' + k }; const v = ['', 'attente', 'rembourse', 'refuse'][alea(4)]; if (v) st[k] = v; });
      const dates = [alea(4), alea(4)].map((n) => 's' + (n + 1)), ops = Array.from({ length: 8 }, () => [alea(5), 's' + (alea(4) + 1), 's' + (alea(4) + 1), [undefined, true, 'autre'][alea(3)], [undefined, 'autre'][alea(2)]]);
      const jouer = (avec) => {
        let h = 1000; Date.now = () => ++h; Math.random = () => 0; depart({ sinistreAssurance: ass, sinistreStatut: st }); const trace = [];
        if (avec) dates.forEach((k, n) => D.dater(R, k, [D1, D2][n]));
        for (const [o, a, b, garder, gd] of ops) {
          if (o <= 1) D.associer(cle(a), b, garder, avec ? gd : undefined); else if (o === 2) D.detacher(a); else if (o === 3) { const g = R.sinistreGroupes[a]; if (g && D.aCote(R, g).includes(a)) D.reprendre(g, a); } else if (avec) D.dater(R, cle(a), D3);
          const s = copie(R); delete s.sinistreDates;
          trace.push(JSON.stringify(COLS.map((c) => Object.entries(s[c] || {}).sort().map(([k, v]) => [k, v && typeof v === 'object' ? Object.entries(v).sort() : v]))), FP.sinistresARecevoir(F).total, FP.resteChargeSinistre(F));
        }
        return trace;
      };
      assert.deepEqual(jouer(true), jouer(false), JSON.stringify({ i, ass, st, dates, ops }));
    }
  } finally { Date.now = horloge; Math.random = hasard; }
});
t('4 000 suites au hasard (2 à 5 documents) : aucune date saisie perdue, aucune date « confirmée » pour un document qui ne l’a jamais eue', () => {
  const horloge = Date.now; let gr = 11, h = 1000, departs = 0; const alea = (n) => { gr = (gr * 1103515245 + 12345) % 2147483648; return Math.floor(gr / 65536) % n; }; Date.now = () => ++h;
  try {
    for (let i = 0; i < 4000; i++) {
      const n = 2 + alea(4), ids = Array.from({ length: n }, (_, k) => 's' + (k + 1)), eues = Object.fromEntries(ids.map((k) => [k, new Set()])), suite = []; let jour = 1;
      depart({ sinistreAssurance: Object.fromEntries(ids.filter(() => alea(3) === 0).map((k) => [k, { numeroDossier: k }])) }, n);
      const posees = () => new Set(Object.values(R.sinistreDates)), membres = (k) => F.filter((f) => cle(f.id) === k).map((f) => f.id);
      for (let p = 0; p < 12; p++) {
        const a = 's' + (alea(n) + 1), b = 's' + (alea(n) + 1), op = alea(3), avant = posees(), k = cle(a), dit1 = lire(a); suite.push([op, a, b]);
        if (op === 0) {
          const o = D.date(R, k), d = '2026-0' + (1 + (jour % 9)) + '-' + String(10 + (jour++ % 18)), M = membres(k), ayant = M.filter((x) => (o ? D.date(R, x) === o : D.date(R, x)));
          D.dater(R, k, d); (ayant.length ? ayant : M).forEach((x) => eues[x].add(d)); assert.equal(dit(a), d); avant.forEach((x) => assert.ok(posees().has(x) || x === o || (!o && ayant.length), 'perdue ' + x + JSON.stringify(suite)));
        } else {
          if (op === 1) { if (cle(b) !== k) { const da = dit1.aConfirmer ? '' : dit1.date, db = D.date(R, cle(b)); D.associer(k, b, [undefined, true, 'autre'][alea(3)]); if (da || db) assert.equal(dit(a), da || db, 'la date de l’incident'); } }
          else { const autres = membres(k).filter((x) => x !== a), D0 = D.date(R, k); if (R.sinistreGroupes[a]) departs++; D.detacher(a); if (autres.length && D0) assert.ok([...autres, a].some((x) => dit(x) === D0), 'date partie nulle part' + JSON.stringify(suite)); }
          avant.forEach((x) => assert.ok(posees().has(x), 'perdue ' + x + ' ' + JSON.stringify(suite)));
        }
        ids.forEach((x) => { const d = D.date(R, x); if (d) assert.ok(eues[x].has(d), x + ' n’a jamais eu ' + d + ' ' + JSON.stringify(suite)); });
        ids.forEach((x) => { if (!lire(x).aConfirmer) assert.ok(membres(cle(x)).some((y) => eues[y].has(lire(x).date)), 'incident ' + JSON.stringify(suite)); });
      }
    }
    assert.ok(departs > 3000, 'assez de détachements : ' + departs);
  } finally { Date.now = horloge; }
});
t('nombre d’accidents : deux dossiers à 3 jours = 1, sauf deux dates saisies différentes ; 31 jours ou un autre véhicule = 2', () => {
  const nb = () => FP.accidentsSinistres(FP.sinistresDossiers([...F])).length; depart({}, 2); F[1].date = '2026-12-04'; assert.equal(nb(), 1);
  D.dater(R, 's1', '2026-12-01'); assert.equal(nb(), 1); D.dater(R, 's2', '2026-12-04'); assert.equal(nb(), 2); D.dater(R, 's2', '2026-12-01'); assert.equal(nb(), 1);
  R.sinistreDates = {}; F[1].date = '2027-01-01'; assert.equal(nb(), 2); F[1].date = '2026-12-04'; F[1].vehiculeImmat = 'ZZ-102-ZZ'; assert.equal(nb(), 2);
});
if (ko) { console.log('\n❌ ' + ko + ' échec(s)'); process.exit(1); } console.log('\n✅ Date du sinistre : tout est vert');

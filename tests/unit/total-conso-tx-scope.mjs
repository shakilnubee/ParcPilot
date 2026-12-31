#!/usr/bin/env node
/* La vue « Total Fleet » ne doit montrer que les transactions des factures TotalEnergies.
 * total_conso_tx est une table PARTAGÉE (Total + Ulys + DKV/autres prestataires, pour le suivi des congés
 * et les anomalies). Bug réel : 57 tx DKV (3 618,59 €) remontaient dans le détail conso de Total Fleet,
 * car la vue n'excluait que les Ulys (carte « ULYS… »), pas les DKV.
 * Ce test réplique le filtre de fleet-views loadConso avec les VRAIS helpers d'app.js.
 * node tests/unit/total-conso-tx-scope.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const s = app.indexOf('FP.estUlys = (f) =>');
const e = app.indexOf('// ⚠️ HELPER CANONIQUE — parse un montant', s);
assert.ok(s > 0 && e > s, 'bloc helpers introuvable');
const block = app.slice(s, e);

const FP = {};
FP.prestataires = () => ([{ id:'total', nom:'TotalEnergies', builtin:true }, { id:'ulys', nom:'Ulys', builtin:true }, { id:'p_dkv', nom:'DKV', builtin:false, statut:'actif' }]);
FP.prestataireParFournisseur = (fo) => { const h = String(fo || '').toLowerCase(); let b = null, L = 0; FP.prestataires().forEach(p => { const n = p.nom.toLowerCase(); if (n.length >= 2 && h.includes(n)) { const sc = n.length + (p.builtin ? 0 : 100); if (!b || sc > L) { b = p; L = sc; } } }); return b; };
// eslint-disable-next-line no-new-func
new Function('FP', block)(FP);

// Réplique du filtre Total (fleet-views loadConso) : exclut Ulys (carte) + autres prestataires (par facnum).
function filtreTotal(consoTx, factures) {
  const other = new Set();
  factures.forEach(f => { if (FP.estReleveCarburantPeage(f) && !FP.estTotalFleet(f) && !FP.estUlys(f)) { const n = String(f.numeroFacture || '').trim(); if (n) other.add(n); } });
  return consoTx.filter(x => !String(x.carte || '').toUpperCase().startsWith('ULYS') && !other.has(String(x.facnum || '').trim()));
}

const factures = [
  { numeroFacture:'G1Q00001', source:'presta-total', fournisseur:'TotalEnergies', type:'carburant' },
  { numeroFacture:'26/656641225/001', source:'presta-p_dkv', fournisseur:'DKV EURO SERVICE', type:'carburant' },
];
const consoTx = [
  { facnum:'G1Q00001', carte:'9571', conducteur:'Joris', montant_ttc:100 },
  { facnum:'26/656641225/001', carte:'704310.0100000048', conducteur:'Aurele', montant_ttc:50 },
  { facnum:'G1Q00001', carte:'ULYS-00004', conducteur:'X', montant_ttc:9 },
  { facnum:'INCONNU', carte:'1234', conducteur:'Y', montant_ttc:7 },
];
const out = filtreTotal(consoTx, factures);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
t('tx DKV exclue de la vue Total Fleet', () => assert.ok(!out.some(x => x.facnum === '26/656641225/001')));
t('tx TotalEnergies gardée', () => assert.ok(out.some(x => x.facnum === 'G1Q00001' && x.carte === '9571')));
t('tx Ulys (carte « ULYS… ») exclue', () => assert.ok(!out.some(x => String(x.carte).toUpperCase().startsWith('ULYS'))));
t('tx à facnum inconnu gardée (aucune perte de Total légitime)', () => assert.ok(out.some(x => x.facnum === 'INCONNU')));
t('2 transactions gardées sur 4', () => assert.equal(out.length, 2));

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);

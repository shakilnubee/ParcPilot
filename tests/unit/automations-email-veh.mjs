// FP.automations.evaluer — les items d'un déclencheur VÉHICULE (CT, doc-véhicule) et AMENDE doivent
// porter l'e-mail du conducteur, sinon l'action e-mail est ignorée en silence (audit V2027, F6).
// On extrait le vrai bloc FP.automations d'app.js et on stubbe ses dépendances.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP_DATA = {
  vehicules: [{ id: 'v1', immat: 'AA-111-BB', chauffeur: 'Sergio', prochainCT: '2027-01-05' }],
  amendes: [{ id: 'a1', prenom: 'Sergio', montant: 90, statut: 'à payer', date: '2026-11-01' }],
  conducteurs: [{ key: 'sergio', prenom: 'Sergio', email: 'sergio@example.com' }],
};
const FP = {
  horsFlotte: () => false,
  alertesOff: () => false,
  ctIgnored: () => false,
  joursRestants: (d) => Math.ceil((new Date(d) - new Date('2026-12-22T00:00:00')) / 86400000),
  euro: (n) => String(n) + ' €',
  montantDu: (a) => a.montant,
  estAPayer: (a) => /payer/i.test(String(a && a.statut || '')),
  condGroupKey: (name) => String(name || '').toLowerCase().trim(),
  normPrenom: (x) => String(x || '').toLowerCase().trim(),
  conducteurContact: (name) => {
    const c = (FP_DATA.conducteurs || []).find(x => x.prenom.toLowerCase() === String(name || '').toLowerCase());
    return c ? { tel: c.tel || '', email: c.email || '' } : {};
  },
};

const a = src.indexOf('FP.automations = {');
assert.ok(a >= 0, 'FP.automations introuvable');
const end = src.indexOf('\n};', a);
assert.ok(end >= 0, 'fin de FP.automations introuvable');
new Function('FP', 'FP_DATA', 'window', src.slice(a, end + 3))(FP, FP_DATA, { addEventListener: () => {} });

// Déclencheur CT (échéance dans ≤ 30 j) → item avec l'e-mail du conducteur du véhicule.
const ctItems = FP.automations.evaluer({ trigger: { type: 'ct', params: { seuilJours: 30 } }, action: { type: 'email' } }, {});
assert.strictEqual(ctItems.length, 1, '1 véhicule avec CT proche');
assert.strictEqual(ctItems[0].email, 'sergio@example.com', 'CT : e-mail du conducteur du véhicule résolu (sinon envoi ignoré)');

// Déclencheur amende à payer → item avec l'e-mail du conducteur de l'amende.
const amItems = FP.automations.evaluer({ trigger: { type: 'amende-apayer', params: { jours: 0 } }, action: { type: 'email' } }, {});
assert.ok(amItems.length >= 1, 'au moins une amende à payer');
assert.strictEqual(amItems[0].email, 'sergio@example.com', 'amende : e-mail du conducteur résolu');

console.log('✓ automations-email-veh : CT / amende portent l\'e-mail du conducteur (action e-mail non ignorée)');

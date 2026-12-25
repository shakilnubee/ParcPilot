// E-mail d'amende — le N° d'avis s'affiche en BADGE (pastille orange translucide), jamais en lien bleu.
//  Régression visée (21/12/2026) : le long n° d'avis était transformé en lien « téléphone » bleu souligné
//  par les clients mail. Correctif : (1) FP.mailDocument porte le meta format-detection (anti-détection) ;
//  (2) FP.mailAmende rend le n° dans une pastille orange translucide (variante #4 validée).
//  Ce test extrait ces 2 fonctions d'app.js et vérifie les deux garde-fous sur une vraie sortie HTML.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

function grab(sig) {
  const b = src.indexOf(sig);
  if (b < 0) throw new Error('introuvable : ' + sig);
  const c = src.indexOf('\n};', b);
  if (c < 0) throw new Error('fin introuvable : ' + sig);
  return src.slice(b, c + 3);
}

const FP = {
  esc: (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  euro: (n) => Number(n).toFixed(2).replace('.', ',') + ' €',
  mailNoWrap: (s) => s,
};
['FP.mailDocument = function', 'FP.ppLogoMail = function', 'FP.mailFooterHtml = function', 'FP.mailAmende = function']
  .forEach((sig) => { new Function('FP', grab(sig))(FP); });

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✓ ' + n); } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

const html = FP.mailAmende({
  lang: 'fr', title: 'Contravention à désigner', prenom: 'Pauline',
  plaque: 'ZT-928-RQ', vehicule: 'TOYOTA C-HR', numeroAvis: '3000000002', nomSoc: 'PXP',
  bodyHtml: '<p>Bonjour Pauline,</p>',
});

test('le document porte le meta format-detection (anti lien téléphone)', () => {
  assert.ok(/<meta name="format-detection" content="telephone=no">/.test(html), 'meta telephone=no manquant');
});

test('le n° d\'avis est rendu en badge orange translucide (variante #4)', () => {
  assert.ok(/background:rgba\(249,115,22,\.13\)/.test(html), 'fond de pastille orange manquant');
  assert.ok(/border-radius:999px/.test(html), 'forme pilule manquante');
  assert.ok(html.indexOf('3000000002') >= 0, 'le numéro doit être présent');
});

test('le n° d\'avis N\'est PAS rendu comme un lien hypertexte (<a href> bleu)', () => {
  // On vérifie qu'aucun <a href...> n'enveloppe directement le numéro (sinon = look lien classique).
  assert.ok(!/<a[^>]+href[^>]*>\s*3000000002/.test(html), 'le numéro ne doit pas être un lien');
});

console.log(`\nmail-avis-badge : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);

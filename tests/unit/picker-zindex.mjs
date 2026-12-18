// Non-régression : les menus déroulants partagés (.fp-jsmenu — FP.searchSelect, FP.conducteurPicker,
// sélecteur de carte) DOIVENT flotter AU-DESSUS des fenêtres modales de formulaire, sinon la liste
// s'affiche derrière le fond sombre d'une modale et le clic tombe sur le backdrop (= « Relier à une fiche
// ne fait rien », bug réel du 18/12/2026 : menu z-index 10000 < modale #prelier-modal z-index 10060).
//
// Invariant vérifié : chaque menu .fp-jsmenu a un z-index STRICTEMENT supérieur au plus haut z-index de
// fenêtre modale de formulaire de l'app (tier 10000–100003), tout en restant sous les overlays système
// (toast/confirm/busy, tier 2147483xxx). Un futur retour à 10000 (ou toute valeur ≤ une modale) échoue ici.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const app = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

// Signature unique du menu partagé .fp-jsmenu (séquence cssText propre aux 3 menus : searchSelect,
// picker date, conducteurPicker) — assez spécifique pour ne PAS capter d'autres éléments.
const SIG = 'border-top:3px solid var(--fp-accent,#F97316);border-radius:12px;box-shadow:0 18px 44px -16px rgba(11,18,32,.34);max-height:280px;overflow:auto;display:none;padding:5px';
// Plancher : au-dessus du plus haut z-index de modale de formulaire observé dans l'app (100003).
const PLANCHER = 100003;
// Plafond : sous le tier des overlays système (toast/confirm/busy) pour ne pas masquer une opération en cours.
const PLAFOND_SYSTEME = 2147483000;

// Récupère chaque bloc cssText de menu .fp-jsmenu et son z-index.
const menus = [];
const re = /z-index:(\d+);background:var\(--fp-surface,#fff\);color:var\(--fp-text,#111A2B\);border:1px solid var\(--fp-border,#E3E8F0\);border-top:3px solid var\(--fp-accent,#F97316\);border-radius:12px;box-shadow:0 18px 44px -16px rgba\(11,18,32,\.34\)/g;
let m;
while ((m = re.exec(app)) !== null) menus.push(Number(m[1]));

let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; } else { fail++; console.error('✗ ' + name); } }

check('au moins 3 menus .fp-jsmenu trouvés (searchSelect, picker date, conducteurPicker)', menus.length >= 3);
check('la signature .fp-jsmenu existe dans app.js', app.includes(SIG));

menus.forEach((z, i) => {
  check(`menu #${i + 1} z-index (${z}) > plancher modales (${PLANCHER})`, z > PLANCHER);
  check(`menu #${i + 1} z-index (${z}) < overlays système (${PLAFOND_SYSTEME})`, z < PLAFOND_SYSTEME);
});

// Garde-fou ciblé sur le cas réel : la modale « Relier à une fiche » (#prelier-modal, controle.html) doit
// rester SOUS le menu du picker (sinon la liste repasse derrière le backdrop).
const controle = fs.readFileSync(path.join(ROOT, 'pages', 'controle.html'), 'utf8');
const mod = controle.match(/prelier-modal[\s\S]{0,400}?z-index:(\d+)/);
check('#prelier-modal présent dans controle.html', !!mod);
if (mod) {
  const zModale = Number(mod[1]);
  const zMenuMin = Math.min(...menus);
  check(`#prelier-modal z-index (${zModale}) < menu picker le plus bas (${zMenuMin})`, zModale < zMenuMin);
}

if (fail) { console.error(`\npicker-zindex : ${fail} échec(s), ${pass} OK`); process.exit(1); }
console.log(`picker-zindex : ${pass} assertions OK (menus .fp-jsmenu au-dessus des modales de formulaire)`);

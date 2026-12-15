// Garde de non-régression — PHOTO DE DÉCLARATION SINISTRE (QR) : SOURCE UNIQUE + échec non silencieux.
//
// Audit (15/12/2026) : à la création d'un dossier depuis une déclaration conducteur (QR), la photo était
// stockée DEUX fois — comme `fact.fileId` de la ligne sinistre ET comme document « Photo déclaration
// conducteur » → même image comptée/affichée en double (« Voir la facture » + « Voir Photo… »). De plus,
// l'échec d'insertion d'une photo était avalé en silence (catch vide, pas de nbFail) → perte possible
// sans message. Ce test verrouille : (1) plus d'écriture `fact.fileId = u` pour la photo de déclaration ;
// (2) l'échec d'insertion incrémente nbFail (alerte visible).
//
// LECTURE SEULE : analyse statique, aucune donnée de prod.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sin = fs.readFileSync(path.join(ROOT, 'pages', 'sinistres.html'), 'utf8');

let ok = 0, ko = 0;
const check = (label, cond) => { if (cond) ok++; else { ko++; console.error('  ✗ ' + label); } };

// 1) SOURCE UNIQUE — la photo de déclaration ne doit PLUS être promue en fileId de la ligne sinistre.
check('sinistres.html : plus d\'écriture `fact.fileId = u` pour la photo de déclaration',
  !/if\s*\(\s*!fact\.fileId\s*\)\s*\{\s*fact\.fileId\s*=\s*u/.test(sin));

// 2) La photo de déclaration reste rangée comme document « Photo déclaration conducteur ».
check('sinistres.html : photo de déclaration insérée comme document (label conservé)',
  /label:\s*'Photo déclaration conducteur'[\s\S]{0,200}FP\.persist\.insert\('documents'/.test(sin));

// 3) ÉCHEC NON SILENCIEUX — l'échec d'insertion d'une photo de déclaration incrémente nbFail.
//    (On isole le bloc de la boucle de déclaration via son libellé, puis on vérifie le catch { nbFail++ }.)
const declBlock = (sin.match(/Photo déclaration conducteur'[\s\S]{0,400}?\}\s*catch\s*\(_\)\s*\{\s*nbFail\+\+;/) || [])[0];
check('sinistres.html : échec d\'une photo de déclaration compté (catch { nbFail++ })', !!declBlock);

console.log(`sinistre-photo-source : ${ok}/${ok + ko} OK`);
if (ko > 0) process.exit(1);

// Garde de non-régression — ISOLATION MULTI-SOCIÉTÉS de l'import facture depuis « À vérifier (mails) ».
//
// Contexte (audit 15/12/2026) : un CEO voit, dans « À vérifier », les mails de TOUTES les sociétés (RLS).
// La facture créée + son PDF DOIVENT être rattachés à la société DU MAIL (av.societe), jamais à la société
// ACTIVE. Avant correctif, l'écriture retombait sur la société active (stampSociete / storageDossierSociete)
// → mauvais rattachement + fuite inter-sociétés. Ce test verrouille le CÂBLAGE qui garantit l'isolation,
// pour qu'une refonte future ne le retire pas en silence (même esprit que le garde `pp-build` de check-bugs).
//
// LECTURE SEULE : analyse statique de fichiers, aucune donnée de prod.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fac = fs.readFileSync(path.join(ROOT, 'pages', 'factures.html'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

let ok = 0, ko = 0;
function check(label, cond) {
  if (cond) { ok++; }
  else { ko++; console.error('  ✗ ' + label); }
}

// 1) La société de destination est déduite du MAIL (_faGmailAv.societe), pas de la société active.
check('factures.html : _destSoc déduit de _faGmailAv.societe',
  /const\s+_destSoc\s*=\s*\(\s*_faGmailAv\s*&&\s*_faGmailAv\.societe/.test(fac));

// 2) Le PDF est téléversé dans le dossier storage de CETTE société (opts.societe passé à uploadScan).
check('factures.html : uploadScan reçoit { societe: _destSoc }',
  /FP\.uploadScan\(\s*_faFile\s*,\s*'factures'\s*,\s*_destSoc\s*\?\s*\{\s*societe:\s*_destSoc\s*\}/.test(fac));

// 3) La ligne facture est explicitement tamponnée avec la société du mail (sinon stampSociete → active).
check('factures.html : newF.societe = _destSoc',
  /if\s*\(\s*_destSoc\s*\)\s*newF\.societe\s*=\s*_destSoc\s*;/.test(fac));

// 4) L'anti-doublon est scopé à la société du mail (requête .eq('societe', _destSoc)), pas au cache actif.
check("factures.html : anti-doublon scopé .eq('societe', _destSoc)",
  /\.eq\(\s*'societe'\s*,\s*_destSoc\s*\)/.test(fac));

// 5) Une facture d'une AUTRE société ne pollue pas les listes visibles de la page (société active).
check('factures.html : push vue page gardé par _belongsActive',
  /_belongsActive/.test(fac) && /if\s*\(\s*_belongsActive\s*\)\s*\{[\s\S]*data\.factures\.push\(newF\)/.test(fac));

// 6) uploadScan honore opts.societe côté app.js (range dans le bon dossier société).
check('app.js : uploadScan → storageDossierSociete(opts.societe)',
  /FP\.storageDossierSociete\(\s*opts\.societe\s*\)/.test(app));

// 7) ÉCHEC NON SILENCIEUX — le marquage « mail traité » qui rate ne doit plus être avalé (A3).
check('factures.html : clôture lot non silencieuse (_markFailed)',
  /_markFailed\s*=\s*true/.test(fac));
check('factures.html : clôture doublon non silencieuse (_markFailedD)',
  /_markFailedD\s*=\s*true/.test(fac));

// 9) A4b — anti-doublon PAR PIÈCE (même mail + même PJ) : identifiant _mailPiece = messageId:attachmentId.
check('factures.html : _mailPiece = messageId:attachmentId',
  /const\s+_mailPiece\s*=[\s\S]{0,160}messageId[\s\S]{0,40}attachmentId/.test(fac));
check('factures.html : newF.mailPiece tracé à l\'enregistrement',
  /if\s*\(\s*_mailPiece\s*\)\s*newF\.mailPiece\s*=\s*_mailPiece/.test(fac));
check('factures.html : _dupByPiece intégré à la condition de doublon',
  /_dupByPiece\s*\|\|\s*\(FP\.dupe/.test(fac));

// 10) La migration additive de la colonne factures.mail_piece existe (idempotente).
check('migration factures.mail_piece présente et idempotente',
  fs.existsSync(path.join(ROOT, 'supabase', 'migrations', '20261215130000_factures_mail_piece.sql')) &&
  /add column if not exists mail_piece/.test(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261215130000_factures_mail_piece.sql'), 'utf8')));

console.log(`gmail-fac-isolation : ${ok}/${ok + ko} OK`);
if (ko > 0) process.exit(1);

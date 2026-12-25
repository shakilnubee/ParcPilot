// Garde de non-régression — ISOLATION MULTI-SOCIÉTÉS de ce qui vient de « À vérifier (mails) », surtout l'import de facture.
//
// Un mail « À vérifier » appartient à UNE société. Depuis « une page = une société », un écran ne le reprend que si c'est la
// société ouverte (FP.mailTransmis) : sinon rien n'est importé et l'écran dit laquelle ouvrir. La facture et son PDF vont
// donc forcément chez la bonne. Ce test vérifie ce refus, puis le câblage anti-doublon et la clôture non silencieuse.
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

// 1) FP.mailTransmis : le vrai code, avec une mémoire d'onglet simulée.
const debut = app.indexOf('FP.mailTransmis = (cle) => {'), code = app.slice(debut, app.indexOf('\n};', debut) + 3);
const lire = (mail, active) => {
  const mem = new Map(mail ? [['fp_gmailfac', JSON.stringify(mail)]] : []), dits = [];
  const sessionStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), removeItem: (k) => mem.delete(k) }, FP = { activeSociete: () => active, notifyError: (m) => dits.push(m) };
  new Function('FP', 'sessionStorage', code)(FP, sessionStorage);
  return { info: FP.mailTransmis('fp_gmailfac'), reste: mem.has('fp_gmailfac'), dits };
};
const r1 = lire({ societe: 'SOC-B', messageId: 'm1' }, 'SOC-B'), r2 = lire({ societe: 'SOC-B', messageId: 'm1' }, 'PXP');
check('mail de la société ouverte → repris', !!r1.info && r1.info.messageId === 'm1' && !r1.dits.length);
check('mail d\'une AUTRE société → rien n\'est repris, l\'écran dit laquelle ouvrir', r2.info === null && !r2.reste && /SOC-B/.test(r2.dits[0] || ''));
check('aucun mail transmis → rien', lire(null, 'PXP').info === null);
for (const [page, cles] of Object.entries({ factures: ['fp_gmailfac'], conducteurs: ['fp_gmailconddoc'], contrats: ['fp_gmaillease'], controle: ['fp_gmailpresta'], entretiens: ['fp_gmailrdv'], sinistres: ['fp_gmailsin'], vehicules: ['fp_gmailct', 'fp_gmailassur', 'fp_gmailvehdoc'] })) for (const c of cles)
  check(page + '.html lit « ' + c + ' » par FP.mailTransmis', new RegExp("FP\\.mailTransmis\\('" + c + "'\\)").test(fs.readFileSync(path.join(ROOT, 'pages', page + '.html'), 'utf8')));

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

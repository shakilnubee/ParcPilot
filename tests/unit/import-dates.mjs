// FP.csv.dateParse : dates d'un fichier importé. null = non reconnue → signalée, jamais écrite vide sans le dire.
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const a = app.indexOf('  dateParse: ('), b = app.indexOf('  // Dates non reconnues d', a); if (a < 0 || b < a) throw new Error('FP.csv.dateParse introuvable');
const FP = { norm: (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') }; FP.csv = new Function('FP', 'return {' + app.slice(a, b) + '}')(FP);
const an = new Date().getFullYear() % 100, deux = (n) => String(n).padStart(2, '0');
const cas = [['15/03/2026', '2026-03-15'], ['05/03/2026', '2026-03-05'], ['5-3-2026', '2026-03-05'], ['15.03.2026', '2026-03-15'], ['15/03/2026 00:00', '2026-03-15'], ['2026-03-15', '2026-03-15'], ['2026-03-15T10:00:00Z', '2026-03-15'],
  ['46096', '2026-03-15'], ['15 mars 2026', '2026-03-15'], ['1er août 2026', '2026-08-01'], ['dim. 15 févr. 2026', '2026-02-15'], ['29/02/2028', '2028-02-29'], ['15/03/27', '2027-03-15'], ['', ''], ['—', ''], [null, ''],
  ['31/02/2026', null], ['03/15/2026', null], ['29/02/2026', null], ['bientôt', null], ['2026', null], ['12/2026', null], ['15/03/0202', null]];
let ko = 0; const voir = (v, attendu, passe) => { const r = FP.csv.dateParse(v, passe), ok = r === attendu; if (!ok) ko++; console.log((ok ? '  ✅ ' : '  ❌ ') + JSON.stringify(v) + ' → ' + JSON.stringify(r) + (ok ? '' : ' attendu ' + JSON.stringify(attendu))); };
cas.forEach(([v, r]) => voir(v, r)); voir('04/09/90', '1990-09-04', true); voir('04/09/' + deux(an + 2), (1900 + an + 2) + '-09-04', true); voir('04/09/' + deux(an), (2000 + an) + '-09-04', true);
console.log(ko ? ko + ' échec(s)' : '✅ Dates importées : OK'); process.exit(ko ? 1 : 0);

#!/usr/bin/env node
// ============================================================
// Vérificateur de bugs automatique — Parc Pilot
// Tourne avant chaque déploiement (hook) ET manuellement :
//   node scripts/check-bugs.mjs
// Contrôles (statiques, rapides, zéro dépendance) :
//   1. Syntaxe JS de assets/js/*.js (node --check)
//   2. Cohérence du cache-busting : un seul ?v= partout
//   3. Liens/assets internes cassés (href/src vers un fichier absent)
//   4. Données publiques : data.js reste VIDE (aucune donnée de société dans un fichier public)
//   5. Anti « contrôle piégé » : pas de masquage d'ancêtre via .closest().style.display
//   … et, plus bas : cohérence de l'interface, manuel ↔ assistant, isolation des sociétés, fonctions FP.xxx existantes.
// Sort en code 1 si un problème est trouvé (→ bloque le déploiement).
// ============================================================
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { Script } from 'node:vm';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { TARGETS, srcHash, HASH_RE } from './min-common.mjs';

const ROOT = resolve(process.argv[2] || '.');
const errors = [];
const warn = [];

// -- liste des .html (racine + pages/) --
function htmlFiles() {
  const out = [];
  for (const f of readdirSync(ROOT)) if (f.endsWith('.html')) out.push(join(ROOT, f));
  const pdir = join(ROOT, 'pages');
  if (existsSync(pdir)) for (const f of readdirSync(pdir)) if (f.endsWith('.html')) out.push(join(pdir, f));
  return out;
}

// 1) Syntaxe JS
for (const js of ['assets/js/app.js', 'assets/js/supabase-client.js', 'assets/js/data.js', 'assets/js/fleet-views.js', 'assets/js/app.min.js', 'assets/js/fleet-views.min.js']) {
  const p = join(ROOT, js);
  if (!existsSync(p)) continue;
  try { execSync(`node --check "${p}"`, { stdio: 'pipe' }); }
  catch (e) { errors.push(`Syntaxe JS invalide : ${js}\n   ${String(e.stderr || e).split('\n').slice(0, 3).join('\n   ')}`); }
}

// 1ter) SYNTAXE DES SCRIPTS INLINE de chaque page HTML.
//   ⚠️ Bug vécu (2026-09) : un `});` manquant dans le script inline de controle.html cassait TOUTE la
//   page (script non parsé → aucun handler → « Chargement… » figé, onglets morts). node --check ne le
//   voyait PAS car il ne teste que les .js AUTONOMES. On extrait donc chaque <script> SANS src et on le
//   passe à node --check (les blocs JSON / template / speculationrules sont ignorés par leur `type`).
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const attrVal = (attrs, name) => { const m = new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i').exec(attrs || ''); return m ? m[1] : null; };
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);
for (const h of htmlFiles()) {
  const txt = readFileSync(h, 'utf8');
  let blk = 0;
  for (const m of txt.matchAll(SCRIPT_RE)) {
    const attrs = m[1] || '', body = m[2] || ''; blk++;
    if (/\bsrc\s*=/i.test(attrs)) continue;                         // script EXTERNE (pas de corps inline)
    const type = (attrVal(attrs, 'type') || '').toLowerCase();
    if (!JS_TYPES.has(type)) continue;                              // JSON / speculationrules / template → pas du JS
    if (!body.trim()) continue;
    const tmp = join(tmpdir(), `pp-inline-${process.pid}-${blk}.mjs`);
    try { if (type === 'module') { writeFileSync(tmp, body); execSync(`node --check "${tmp}"`, { stdio: 'pipe' }); } else new Script(body); }   // (Script : compile sans exécuter)
    catch (e) {
      const line = txt.slice(0, m.index).split('\n').length;        // n° de ligne du <script> dans le HTML
      errors.push(`Script inline invalide dans ${h.replace(ROOT + '/', '')} (bloc #${blk}, ~ligne ${line}) :\n   ${String(e.stderr || e).split('\n').slice(0, 3).join('\n   ')}`);
    } finally { if (type === 'module') try { unlinkSync(tmp); } catch (_) {} }
  }
}

// 1bis) GARDE-FOU MINIFICATION : chaque .min.js DOIT correspondre à sa source (empreinte en tête).
//   Empêche de déployer un JS minifié PÉRIMÉ (source éditée sans relancer build-min).
for (const t of TARGETS) {
  const sp = join(ROOT, t.src), op = join(ROOT, t.out);
  if (!existsSync(sp)) continue;
  if (!existsSync(op)) { errors.push(`Minifié manquant : ${t.out}. Lance : node scripts/build-min.mjs`); continue; }
  const want = srcHash(readFileSync(sp, 'utf8'));
  const m = HASH_RE.exec(readFileSync(op, 'utf8'));
  const got = m ? m[1] : null;
  if (got !== want) errors.push(`Minifié PÉRIMÉ : ${t.out} (empreinte ${got || 'absente'} ≠ source ${want}). ${t.src} a changé → relance : node scripts/build-min.mjs`);
}

// 2) Cohérence du cache-busting (?v=...) — UNIQUEMENT sur les assets partagés
//    (tailwind.css, styles.css, app.js, supabase-client.js, data.js, lucide.min.js).
//    On ignore les ?v= sur d'autres ressources (ex. logos images) qui ont leur propre versionnage.
const versions = new Set();
const ASSET_V = /(?:tailwind\.css|styles\.css|app\.min\.js|app\.js|supabase-client\.js|data\.js|fleet-views\.min\.js|fleet-views\.js|lucide\.min\.js)\?v=([A-Za-z0-9]+)/g;
for (const h of htmlFiles()) {
  const txt = readFileSync(h, 'utf8');
  for (const m of txt.matchAll(ASSET_V)) versions.add(m[1]);
}
if (versions.size > 1) {
  errors.push(`Cache-busting incohérent : plusieurs versions ?v= sur les assets partagés (${[...versions].join(', ')}). Bumpe TOUT au même numéro.`);
}

// 2bis) Balise de version « pp-build » (en tête de chaque page) : UN SEUL numéro, égal au ?v= des assets.
//   Bug vécu (2026-12) : ce numéro était changé à la main page par page → 8 valeurs différentes. Passer
//   d'une page à une autre de numéro différent VIDAIT les caches et RECHARGEAIT la page à chaque fois
//   (menu qui saute, « Retour » qui apparaît puis disparaît, lenteur). À chaque bump du ?v=, bumper aussi B.
{
  const PPB = /\/\* pp-build \*\/\(function\(\)\{try\{var B="([A-Za-z0-9]+)"/;
  const bs = new Map();
  for (const h of htmlFiles()) {
    const m = readFileSync(h, 'utf8').match(PPB);
    if (m) { if (!bs.has(m[1])) bs.set(m[1], []); bs.get(m[1]).push(h.replace(ROOT + '/', '')); }
  }
  const v = versions.size === 1 ? [...versions][0] : null;
  if (bs.size > 1 || (v && bs.size === 1 && !bs.has(v))) {
    errors.push(`Balise pp-build incohérente : ${[...bs].map(([b, f]) => `${b} (${f.length} page(s), ex. ${f[0]})`).join(', ')}${v ? ` — attendu partout : ${v} (= ?v=)` : ''}. Chaque écart recharge la page au changement d'onglet.`);
  }
}

// 2ter) Script inline du menu de gauche : chaque page à barre latérale porte une copie IDENTIQUE du modèle
//   scripts/sidebar-prerender.inline.js (sinon le menu « saute » au chargement). Corriger : node scripts/sync-sidebar-prerender.mjs
try {
  const tplPath = join(ROOT, 'scripts', 'sidebar-prerender.inline.js');
  if (existsSync(tplPath)) {
    const tpl = readFileSync(tplPath, 'utf8').trim();
    for (const h of htmlFiles()) {
      const txt = readFileSync(h, 'utf8');
      if (!/<aside class="fp-sidebar[\s"]/.test(txt)) continue;
      if (!txt.includes(tpl)) errors.push(`Menu de gauche : ${h.replace(ROOT + '/', '')} n'a pas la copie à jour de scripts/sidebar-prerender.inline.js → lance : node scripts/sync-sidebar-prerender.mjs`);
    }
  }
} catch (e) { errors.push('Contrôle du script de menu impossible : ' + e.message); }

// 3) Liens / assets internes cassés
const IGNORE = /^(https?:|mailto:|tel:|javascript:|data:|#|\{)/i;
for (const h of htmlFiles()) {
  const txt = readFileSync(h, 'utf8');
  const base = dirname(h);
  for (const m of txt.matchAll(/(?:href|src)\s*=\s*"([^"]+)"/g)) {
    let ref = m[1].trim();
    if (!ref || IGNORE.test(ref)) continue;
    ref = ref.split('?')[0].split('#')[0];               // enlève ?v=… et #ancre
    if (!/\.(html|js|css|svg|png|jpg|jpeg|webp|ico)$/i.test(ref)) continue; // que les fichiers locaux
    const target = resolve(base, ref);
    if (!existsSync(target)) {
      errors.push(`Lien cassé dans ${h.replace(ROOT + '/', '')} : "${m[1]}" → fichier introuvable`);
    }
  }
}

// 3bis) Dépendance SDK Supabase — toute page qui charge supabase-client.js DOIT charger le SDK
// (assets/js/vendor/supabase.js) AVANT, sinon supabase-client fait un return précoce → FP.supabase
// jamais défini → page bloquée (« Chargement impossible »). Bug vécu le 08/12 sur mes-societes.html,
// invisible aux tests qui mockaient app.js. Garde-fou reproductible (cf. Leçons 04/12, point 4).
for (const h of htmlFiles()) {
  const txt = readFileSync(h, 'utf8');
  const posClient = txt.search(/src\s*=\s*"[^"]*supabase-client\.js/i);
  if (posClient < 0) continue;                                   // page qui n'utilise pas le client → rien à vérifier
  const posSdk = txt.search(/src\s*=\s*"[^"]*vendor\/supabase\.js/i);
  if (posSdk < 0 || posSdk > posClient) {
    errors.push(`SDK Supabase manquant dans ${h.replace(ROOT + '/', '')} : charge <script src="assets/js/vendor/supabase.js?v=…"> AVANT supabase-client.js (sinon FP.supabase n'est jamais défini → page bloquée « Chargement impossible »).`);
  }
}

// 4) DONNÉES PUBLIQUES — data.js est servi à tout le monde, SANS connexion : il doit rester VIDE.
//    « Anonymisé » ne suffit pas (une plaque, une facture ou un montant identifient un client) → VIDE, et assez
//    court pour qu'aucune donnée ne se cache dans un commentaire.
//    Besoin de données dans un test ? tests/fixtures/flotte-fictive.js (jeu 100 % inventé), jamais ce fichier.
const DATA_VIDE = 'window.FP_DATA = { vehicules: [], amendes: [], factures: [], conducteurs: [] };';
const dataPath = join(ROOT, 'assets/js/data.js');
if (existsSync(dataPath)) {
  const brut = readFileSync(dataPath, 'utf8');
  const code = brut.split('\n').filter(l => l.trim() && !/^\s*\/\//.test(l)).join('\n').trim();
  if (code !== DATA_VIDE || brut.length > 1500) errors.push(`Données publiques : assets/js/data.js doit contenir UNIQUEMENT « ${DATA_VIDE} » et un court commentaire (fichier lisible par tous sans connexion). Retire toute donnée, même anonymisée.`);
}

// 5) Anti « contrôle piégé » : ne jamais masquer un conteneur ANCÊTRE via .closest(...).style.display
//    Bug historique : un <select> « Filtrer par loueur » masquait la carte qui le contenait
//    (sel.closest('div').style.display='none') → le filtre disparaissait avec la carte, plus moyen
//    de revenir. RÈGLE : masquer un wrapper DÉDIÉ (document.getElementById('...-wrap')), jamais
//    l'ancêtre trouvé par closest() qui embarque le contrôle lui-même.
const TRAP = /\.closest\([^)]*\)\s*\.style\.display\s*=/;
for (const h of htmlFiles()) {
  const lines = readFileSync(h, 'utf8').split('\n');
  lines.forEach((ln, i) => {
    if (TRAP.test(ln)) errors.push(`Contrôle potentiellement piégé dans ${h.replace(ROOT + '/', '')}:${i + 1} : masquage d'un ancêtre via .closest(...).style.display — le contrôle serait caché avec son conteneur. Masque un wrapper dédié (getElementById), pas l'ancêtre.`);
  });
}

// 7) RÉFÉRENTIEL — IDENTITÉ : un champ « nom complet » / « nom et prénom » est INTERDIT.
//    Une personne = DEUX champs « Prénom » puis « Nom » (CLAUDE.md § Checklist obligatoire). On cible les
//    LIBELLÉS/placeholders explicitement COMBINÉS (« nom et prénom », « nom complet », « full name »…) ; on
//    N'inclut PAS le simple placeholder « Prénom Nom » (utilisé légitimement comme indice de recherche par les
//    sélecteurs de conducteur FP.conducteurPicker). Exception justifiée → « pp-allow:nom-unique » SUR la ligne.
const FULLNAME_RE = /(nom\s*(?:et|&amp;|&)\s*pr[eé]nom|pr[eé]nom\s*(?:et|&amp;|&)\s*nom|nom\s+complet|full\s*-?\s*name|fullname|display\s*-?\s*name)/i;
for (const h of htmlFiles()) {
  const rel = h.replace(ROOT + '/', '');
  readFileSync(h, 'utf8').split('\n').forEach((ln, i) => {
    if (!/(placeholder\s*=|<label\b|field-label)/i.test(ln)) return;   // uniquement un libellé/placeholder de champ
    if (/pp-allow:\s*nom-unique/i.test(ln)) return;                     // exception documentée
    if (FULLNAME_RE.test(ln)) errors.push(`Identité : champ « nom complet / nom et prénom » détecté dans ${rel}:${i + 1} — utilise DEUX champs « Prénom » puis « Nom » (jamais un seul). Exception justifiée ? ajoute « pp-allow:nom-unique » sur la ligne (avec commentaire).`);
  });
}

// 8) RÉFÉRENTIEL — « Voir tout / Voir plus » ne doit PAS être un <details> natif (rend moche ; vrai toggle
//    repliable attendu, CLAUDE.md § 0bis). Exception → « pp-allow:details » sur la ligne.
const DETAILS_VOIR = /<summary\b[^>]*>[^<]*voir\s*(?:tout|plus|moins|\d)/i;
for (const h of htmlFiles()) {
  const rel = h.replace(ROOT + '/', '');
  readFileSync(h, 'utf8').split('\n').forEach((ln, i) => {
    if (DETAILS_VOIR.test(ln) && !/pp-allow:\s*details/i.test(ln)) errors.push(`« Voir tout » en <details> natif dans ${rel}:${i + 1} — utilise un vrai toggle repliable (3 lignes + bouton « Voir tout (N) » / « Voir moins »), pas <details>.`);
  });
}

// 10) RÉFÉRENTIEL — COHÉRENCE UI : pas de confirm() NATIF sur un écran chargeant app.js (CLAUDE.md
//     § « MÊME ACTION = MÊME COMPOSANT »). window.confirm = vilaine boîte navigateur, non brandée, bloquante.
//     Utilise FP.confirm (modale brandée, asynchrone : « if (!(await FP.confirm('…'))) return; », handler async).
//     ⚠️ Ciblé pour ZÉRO faux positif : on ne scanne QUE les pages avec app.js (les pages PUBLIQUES
//     onboarding/contrat/devis/promo/prospects gardent leur natif, non scannées), on ignore le repli
//     « FP.confirm ? … : confirm(…) » (FP.confirm sur la ligne) et on NE cible PAS alert() (déjà redirigé
//     vers FP.alert par app.js, + replis légitimes « else alert »/gardes window.FP). Exception justifiée →
//     « pp-allow:confirm-natif » SUR la ligne (avec commentaire).
// Attrape `confirm(` nu ET `window.confirm(` / `self.confirm(` / `globalThis.confirm(`
// (la 1re alternative exclut un point devant « confirm » → ratait `window.confirm(`).
// Les lignes du repli légitime « FP.confirm ? await FP.confirm(…) : window.confirm(…) » restent
// ignorées par le garde `FP.confirm` ci-dessous (elles contiennent `FP.confirm`).
const CONFIRM_NATIF = /(?:^|[^.\w])confirm\s*\(|(?:window|self|globalThis)\.confirm\s*\(/;
// prompt() natif = même problème que confirm() (boîte navigateur non brandée, bloquante) → FP.prompt
// (modale brandée async) ou FP.newGroupeModal. Le `[^.\w]` exclut FP.prompt( ; les constantes SCAN_PROMPT/
// *_PROMPT n'ont pas « prompt( » en minuscules → pas de faux positif. Exception → « pp-allow:prompt-natif ».
const PROMPT_NATIF = /(?:^|[^.\w])prompt\s*\(|(?:window|self|globalThis)\.prompt\s*\(/;
for (const h of htmlFiles()) {
  const txt = readFileSync(h, 'utf8');
  if (!/assets\/js\/app(\.min)?\.js/.test(txt)) continue;      // uniquement les écrans applicatifs (app.js chargé)
  const rel = h.replace(ROOT + '/', '');
  txt.split('\n').forEach((ln, i) => {
    if (CONFIRM_NATIF.test(ln) && !/FP\.confirm/.test(ln) && !/pp-allow:\s*confirm-natif/i.test(ln)) {
      errors.push(`confirm() natif dans ${rel}:${i + 1} — remplace par FP.confirm (modale brandée async : « if (!(await FP.confirm('…'))) return; », passe le handler en async). Repli légitime ? ajoute « pp-allow:confirm-natif » sur la ligne.`);
    }
    if (PROMPT_NATIF.test(ln) && !/FP\.prompt/.test(ln) && !/pp-allow:\s*prompt-natif/i.test(ln)) {
      errors.push(`prompt() natif dans ${rel}:${i + 1} — remplace par FP.prompt (modale brandée async) ou la modale commune FP.newGroupeModal. Repli légitime ? ajoute « pp-allow:prompt-natif » sur la ligne.`);
    }
  });
}

// 9) BALISES E-MAIL INCONNUES (classe du bug {revision} parti littéralement) : toute balise {xxx} présente
//    dans les modèles canoniques FP.MAIL_DEFAUT / FP.MAIL_OBJET_DEFAUT (app.js) DOIT être résolue par
//    FP.fillTags (sa `map`) — sinon elle partirait telle quelle dans l'e-mail. L'allowlist se DÉDUIT
//    automatiquement de la map de fillTags (+ {lien}, résolu par les messages « Prévenir »), donc ajouter
//    une balise à fillTags suffit à l'autoriser. Si la structure n'est pas analysable, on n'émet qu'un warn.
try {
  const appTxt = readFileSync(join(ROOT, 'assets/js/app.js'), 'utf8');
  const mapM = /FP\.fillTags\s*=[\s\S]*?const map = \{([^}]*)\}/.exec(appTxt);
  const grab = (name) => { const i = appTxt.indexOf('FP.' + name); if (i < 0) return ''; const j = appTxt.indexOf('\n};', i); return j < 0 ? '' : appTxt.slice(i, j); };
  const templates = grab('MAIL_DEFAUT') + '\n' + grab('MAIL_OBJET_DEFAUT');
  if (!mapM || !templates.trim()) {
    warn.push('Balises e-mail : impossible de localiser FP.fillTags/MAIL_DEFAUT dans app.js → garde anti-{balise inconnue} non appliqué (vérifie manuellement).');
  } else {
    const allow = new Set((mapM[1].match(/[a-zA-Z_]+\s*:/g) || []).map(s => s.replace(/\s*:$/, '')));
    allow.add('lien'); // résolu par les messages « Prévenir » (FP.msg/prev*), pas par fillTags
    allow.add('infos'); // résolu par fillTags via une ligne dédiée (s.replace(/{infos}/…)) = infos pratiques + note
    allow.add('infraction'); // modèles d'amende : résolu par FP.applyMailTags (date/heure de l'infraction), pas fillTags
    const used = [...new Set((templates.match(/\{[a-zA-Z_]+\}/g) || []).map(t => t.slice(1, -1)))];
    const unknown = used.filter(t => !allow.has(t));
    if (unknown.length) errors.push(`Balise(s) e-mail INCONNUE(S) dans FP.MAIL_DEFAUT/MAIL_OBJET_DEFAUT : {${unknown.join('}, {')}} — non résolue(s) par FP.fillTags (partirait(ent) littéralement dans l'e-mail, comme le bug {revision}). Ajoute la balise à la map de FP.fillTags (app.js), ou corrige le modèle.`);
  }
} catch (e) { warn.push('Balises e-mail : garde non exécuté (' + String(e).slice(0, 80) + ').'); }

// 6) GARDE-FOU ANTI-PERTE (NON bloquant, warning seulement) : vérifie que le correctif de FOND du moteur
//    de fusion (« une suppression de clé synchronisée est vraiment appliquée », pas de husk {} qui
//    ressuscite l'entrée) est toujours présent dans mergeMap. S'il disparaissait, toute la famille de bugs
//    « ça revient » (RDV garage, immobilisation, anomalies…) pourrait réapparaître. ⚠️ Enveloppé dans un
//    try/catch et poussé dans `warn` (jamais `errors`) → NE PEUT PAS bloquer un déploiement.
try {
  const appTxt = readFileSync(join(ROOT, 'assets/js/app.js'), 'utf8');
  if (!/if \(ov === undefined\) \{ delete out\[k\]; return; \}/.test(appTxt)) {
    warn.push('Anti-perte : le correctif de fusion « suppression réelle » semble ABSENT de mergeMap (app.js) → risque de retour des bugs « ça revient ». Détails : node scripts/audit-persist.mjs');
  }
} catch (e) { /* jamais bloquant */ }

// 11) SOURCE UNIQUE — modèle d'import (assets/js/import-template.js, utilisé par l'onboarding SANS app.js)
//     DOIT avoir EXACTEMENT les mêmes colonnes, dans le même ordre, que l'import des pages Véhicules /
//     Conducteurs (FP.injectDataIO). Sinon un client remplirait un modèle incompatible avec l'import.
try {
  const tplPath = join(ROOT, 'assets/js/import-template.js');
  if (existsSync(tplPath)) {
    const tpl = readFileSync(tplPath, 'utf8');
    const sliceArray = (t, fromIdx) => { const s = t.indexOf('[', fromIdx); if (s < 0) return ''; let d = 0; for (let i = s; i < t.length; i++) { if (t[i] === '[') d++; else if (t[i] === ']') { d--; if (d === 0) return t.slice(s + 1, i); } } return ''; };
    // Capte les libellés en guillemets SIMPLES ou DOUBLES (ex. "Pays d'immatriculation", "Prix d'achat").
    const LBL_RE = /label:\s*(?:'([^']+)'|"([^"]+)")/g;
    const tplLabels = (type) => { const i = tpl.indexOf(type + ':'); if (i < 0) return null; return [...sliceArray(tpl, i).matchAll(LBL_RE)].map(m => m[1] || m[2]); };
    // Pour l'import : libellés ET alias (en-têtes alternatifs acceptés) de chaque colonne FP.injectDataIO.
    const pageCols = (file) => {
      const p = join(ROOT, file); if (!existsSync(p)) return null;
      const t = readFileSync(p, 'utf8'); const io = t.indexOf('FP.injectDataIO({'); if (io < 0) return null;
      const ci = t.indexOf('columns:', io); if (ci < 0) return null;
      const block = sliceArray(t, ci); const labels = [], aliases = [];
      for (const m of block.matchAll(/\{[^{}]*\}/g)) {
        const e = m[0]; if (/readonly:\s*true/.test(e)) continue;
        const km = /key:\s*'([^']+)'/.exec(e); if (km && km[1] === 'id') continue;
        const lm = /label:\s*(?:'([^']+)'|"([^"]+)")/.exec(e); if (lm) labels.push(lm[1] || lm[2]);
        const am = /aliases:\s*\[([^\]]*)\]/.exec(e); if (am) for (const a of am[1].matchAll(/'([^']+)'|"([^"]+)"/g)) aliases.push(a[1] || a[2]);
      }
      return { labels, aliases };
    };
    // ⚠️ Le modèle CLIENT (import-template.js) peut être un SOUS-ENSEMBLE SIMPLIFIÉ des colonnes d'import
    //    (champs techniques retirés côté client). La règle n'est donc plus l'égalité stricte, mais :
    //    « chaque colonne du modèle téléchargé DOIT être reconnue par l'import » (libellé OU alias). Sinon le
    //    client remplirait une colonne que l'import ignorerait → donnée perdue en silence.
    for (const [type, file] of [['vehicules', 'pages/vehicules.html'], ['conducteurs', 'pages/conducteurs.html']]) {
      const want = tplLabels(type), page = pageCols(file);
      if (!want || !page || !want.length || !page.labels.length) { warn.push(`Garde modèle import : extraction impossible (${type} / ${file}) — vérifie manuellement.`); continue; }
      const importable = new Set([...page.labels, ...page.aliases]);
      const missing = want.filter(l => !importable.has(l));
      if (missing.length) errors.push(`Modèle d'import INCOMPATIBLE (${type}) : des colonnes du modèle client (import-template.js) ne sont PAS reconnues par l'import de ${file} : ${missing.join(', ')}.\n   → ajoute ces libellés (ou un alias) aux colonnes FP.injectDataIO de la page, sinon le client remplirait un modèle non importable.`);
    }
  }
} catch (e) { warn.push('Garde modèle import non exécuté (' + String(e).slice(0, 80) + ').'); }

// 12) GARDE AUTO-SYNC KB ASSISTANT : assets/js/assistant-kb.json DOIT être régénéré depuis le manuel.
//     Le copilote explique « comment faire X » à partir du manuel = SOURCE UNIQUE. Si le manuel change sans
//     régénérer la KB, l'assistant répondrait du périmé → on bloque le déploiement (comme les .min.js).
try {
  const mod = await import('./build-assistant-kb.mjs');
  const kbPath = join(ROOT, 'assets/js/assistant-kb.json');
  if (!existsSync(kbPath)) {
    errors.push('assistant-kb.json absent → lance : node scripts/build-assistant-kb.mjs');
  } else {
    const { kb, warnings } = mod.buildKb();
    const want = mod.serialize(kb);
    const got = readFileSync(kbPath, 'utf8').trim();
    let gotStable = null; try { gotStable = mod.serialize(JSON.parse(got)); } catch (_) {}
    if (gotStable !== want) errors.push('assistant-kb.json PÉRIMÉ (désynchronisé du manuel) → relance : node scripts/build-assistant-kb.mjs');
    for (const w of (warnings || [])) if (/Route inexistante/.test(w)) errors.push('KB assistant : ' + w);
  }
} catch (e) { warn.push('Garde KB assistant non exécuté (' + String(e).slice(0, 80) + ').'); }

// 13) UNE PAGE = UN COMPTE + UNE SOCIÉTÉ : chaque page connectée à la base porte la copie à jour de
//     scripts/depart-page.inline.js, juste après « pp-build » (sans elle, la page ne sait pas de quelle société elle est).
try {
  const { template, estPageApp } = await import('./sync-depart-page.mjs');
  const tpl = template();
  for (const h of htmlFiles()) {
    const txt = readFileSync(h, 'utf8'); if (!estPageApp(txt)) continue;
    const i = txt.indexOf(tpl), autres = (i < 0 ? '' : txt.slice(0, i)).match(/<script\b/g) || [];
    if (i < 0 || autres.length > 1) errors.push(`Société de la page : ${h.replace(ROOT + '/', '')} n'a pas la copie à jour de scripts/depart-page.inline.js avant ses autres scripts → lance : node scripts/sync-depart-page.mjs`);
  }
} catch (e) { errors.push('Contrôle du script de départ impossible : ' + e.message); }

// 14) ISOLATION DES SOCIÉTÉS dans le code du site (incident « société clonée », 12/2026) :
//     a) jamais de société « par défaut » : société inconnue = rien n'est lu ni écrit. Le nom de la première société ne sert
//        donc qu'à une COMPARAISON (=== / !==), pour ses données d'avant ; partout ailleurs il est refusé ;
//     b) la société ouverte se demande à FP.activeSociete(), jamais à la mémoire du navigateur (un autre onglet la change) ;
//     c) une requête DIRECTE sur une table de données nomme sa société (FP.deLaSociete, .eq('societe'…) ou societe dans la
//        ligne) : le CEO a le droit de tout lire et écrire, la base seule ne l'arrêterait pas.
//     Exception voulue → « pp-allow:toutes-societes » sur la ligne, avec la raison.
{
  const TABLES = 'vehicules|amendes|factures|conducteurs|documents|emprunts|interventions|total_conso|total_conso_tx|ulys_conso|ulys_lignes|km_requests|km_qr|qr_scans|gmail_a_verifier|edl_signatures|declarations_conducteur|controle_findings|settings_items|driver_absences|vehicle_assignments|lease_contracts|lease_overrides|ia_usage|google_api_usage|audit_log|onboarding_events|email_log';
  const DIRECT = new RegExp("(?<!storage)\\.from\\(\\s*['\"`](" + TABLES + ")['\"`]\\s*\\)", 'g'), DEFAUT = /(?<![=!]==?\s*)['"`]PXP['"`]/, NOYAU = /supabase-client\.js$/;
  const jsDir = join(ROOT, 'assets/js'), fichiers = htmlFiles().concat(readdirSync(jsDir).filter((f) => f.endsWith('.js') && !f.endsWith('.min.js')).map((f) => join(jsDir, f)));
  for (const f of fichiers) {
    const txt = readFileSync(f, 'utf8'), nom = f.replace(ROOT + '/', ''), corps = txt.replace(/<script>\/\* pp-depart [\s\S]*?<\/script>/, (m) => m.replace(/[^\n]/g, ' '));
    const L = corps.split('\n'), ligne = (i) => corps.slice(0, i).split('\n').length;
    L.forEach((l, i) => {
      if (/^\s*(\/\/|\*|<!--)/.test(l) || /pp-allow:toutes-societes/.test(l)) return;
      if (DEFAUT.test(l) && !/const HISTORIQUE = /.test(l)) errors.push(`Société par défaut interdite dans ${nom}:${i + 1} (« PXP » de secours) : société inconnue = ne rien lire ni écrire.`);
      if (!NOYAU.test(f) && /(local|session)Storage(\.getItem\(|\[|\.)\s*['"`]?fp_societe\b/.test(l)) errors.push(`${nom}:${i + 1} lit la société dans la mémoire du navigateur (un autre onglet la change) → FP.activeSociete().`);
    });
    if (NOYAU.test(f)) continue;
    for (const m of corps.matchAll(DIRECT)) {
      const i = m.index, suite = corps.slice(i, i + 700).split(/;\s*(?:\n|\})/)[0], avant = corps.slice(Math.max(0, i - 90), i), ajout = /\.(insert|upsert)\(/.test(suite.slice(0, 120));
      if (/deLaSociete\([^;]*$/.test(avant) || /\.eq\(\s*'societe'/.test(suite) || (ajout && /\bsociete\b/.test(corps.slice(Math.max(0, i - 1600), i) + suite)) || /pp-allow:toutes-societes/.test(L[ligne(i) - 1])) continue;
      errors.push(`Requête sans société dans ${nom}:${ligne(i)} (table « ${m[1]} ») → FP.deLaSociete(requête), FP.selectAllPaged ou FP.persist.`);
    }
  }
}

// 15) UNE FONCTION « FP.xxx » UTILISÉE DOIT EXISTER. Un bloc effacé par erreur, ou un nom mal écrit gardé par
//     « FP.x ? FP.x() : … », ne se voyait qu'à l'écran : la fonctionnalité disparaissait sans aucune erreur.
{
  const jsDir = join(ROOT, 'assets/js'), textes = Object.fromEntries(htmlFiles().concat(readdirSync(jsDir).filter((f) => f.endsWith('.js') && !f.endsWith('.min.js')).map((f) => join(jsDir, f))).map((f) => [f, readFileSync(f, 'utf8')]));
  const blanc = (m) => m.replace(/[^\n]/g, ' '), sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blanc).replace(/<!--[\s\S]*?-->/g, blanc).replace(/(^|[^:'"`\\])(\/\/[^\n]*)/g, (m, a, c) => a + blanc(c));
  const app = textes[join(jsDir, 'app.js')], d = app.indexOf('\nconst FP = {'), socle = app.slice(d, app.indexOf('\n};', d));
  const connues = new Set([...socle.matchAll(/^  (?:async\s+)?(\w+)\s*[:(]/gm)].map((m) => m[1]));
  for (const t of Object.values(textes)) for (const m of t.matchAll(/\bFP\.(\w+)\s*(?:\|\||\?\?)?=(?!=)/g)) connues.add(m[1]);
  if (connues.size < 500) errors.push('Contrôle des fonctions FP.xxx : définitions introuvables dans app.js (le contrôle est à réparer).');
  for (const [f, t] of Object.entries(textes)) sansCommentaires(t).split('\n').forEach((l, i) => {
    for (const nom of new Set([...l.matchAll(/\bFP\.(\w+)/g)].map((m) => m[1]))) if (!connues.has(nom)) errors.push(`FP.${nom} n'existe pas — utilisé dans ${f.replace(ROOT + '/', '')}:${i + 1}.`);
  });
}

// 16) EXEMPLES INVENTÉS SEULEMENT (dépôt public) : une plaque écrite dans le code, un test ou une doc désigne un vrai véhicule,
//     donc un vrai client. Exemples admis : série « Z… » (jamais attribuée) ou plaques d'exemple évidentes (AB-123-CD, AA-111-AA).
{
  const EXEMPLE = /^(?:Z.*|([A-Z])\1-\d{3}-([A-Z])\2|AB-123-CD|AA-123-BC|CD-456-EF|TA-001-AA|TB-001-BB|AA-000-ZZ|FA-999-ZZ|VE-000-ND)$/;
  const parcourir = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => /^(\.git|\.claude|node_modules|vendor|historique|test-results|playwright-report)$/.test(e.name) ? [] : e.isDirectory() ? parcourir(join(d, e.name)) : /\.(html|js|mjs|ts|sql|md|txt|json)$/.test(e.name) && !/\.min\.js$|package-lock/.test(e.name) ? [join(d, e.name)] : []);
  for (const f of parcourir(ROOT)) readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
    for (const m of l.matchAll(/(?<![A-Za-z0-9_#-])(?:([A-HJ-NP-TV-Z]{2})[- ]?(\d{3})[- ]?([A-HJ-NP-TV-Z]{2})|([a-hj-np-tv-z]{2})-(\d{3})-([a-hj-np-tv-z]{2}))(?![A-Za-z0-9])/g)) if (!EXEMPLE.test(m.slice(1).filter(Boolean).join('-').toUpperCase())) errors.push(`Plaque peut-être réelle dans ${f.replace(ROOT + '/', '')}:${i + 1} (${m[0]}) → utilise une plaque inventée « Z… » (ex. ZA-101-FB).`);
  });
}

// 17) UNE SEULE fonction serveur de lecture : « scan-doc ». L'ancienne (même nom, S majuscule) ne comptait pas les scans dans le plafond IA.
for (const f of htmlFiles().concat(readdirSync(join(ROOT, 'assets/js')).filter((x) => x.endsWith('.js')).map((x) => join(ROOT, 'assets/js', x)))) if (/['"]Scan-doc['"]/.test(readFileSync(f, 'utf8'))) errors.push(`Ancienne fonction « Scan-doc » appelée dans ${f} : utiliser FP._SCAN_FN.`);

// -- rapport --
if (warn.length) for (const w of warn) console.log(`⚠️  ${w}`);
if (errors.length) {
  console.error(`\n❌ ${errors.length} problème(s) détecté(s) :\n`);
  for (const e of errors) console.error(' • ' + e);
  console.error('\nCorrige avant de déployer.');
  process.exit(1);
}
console.log('✅ check-bugs : RAS (syntaxe JS, cache ?v=, liens internes, data.js vide, identité 2 champs, Voir-tout, confirm natif, KB assistant synchro, isolation des sociétés, fonctions existantes, plaques inventées).');

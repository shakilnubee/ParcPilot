#!/usr/bin/env node
// ───────────────────────────────────────────────────────────────────────────────────────────────
// GÉNÉRATEUR DE BASE DE CONNAISSANCES DE L'ASSISTANT — Phase 1 (socle auto-synchronisé)
//
// But : l'assistant « copilote » doit expliquer COMMENT utiliser Parc Pilot (en plus de répondre sur les
// données). La SOURCE UNIQUE de ces explications = le manuel utilisateur `pages/manuel.html`, qui est DÉJÀ
// obligatoire à mettre à jour à chaque fonctionnalité (règle CLAUDE.md). Ce script en dérive une base de
// connaissances structurée `assets/js/assistant-kb.json` : 1 entrée = 1 `.man-item` (titre + texte + section
// + route réelle + mots-clés). Aucune réponse prédéfinie à maintenir à la main.
//
// MISE À JOUR AUTOMATIQUE : `scripts/check-bugs.mjs` regénère la KB et ÉCHOUE si le fichier commité est
// périmé (même principe que l'empreinte des .min.js) → impossible de déployer une KB désynchronisée du
// manuel. Quand le manuel change, on relance `node scripts/build-assistant-kb.mjs`.
//
// FIABILITÉ : chaque route est validée contre un vrai fichier de page (pas de lien inventé). Le texte des
// étapes vient du manuel (jamais inventé par l'IA).
// ───────────────────────────────────────────────────────────────────────────────────────────────
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANUEL = path.join(ROOT, 'pages', 'manuel.html');
const OUT = path.join(ROOT, 'assets', 'js', 'assistant-kb.json');

// Section du manuel → vraie route de la page (validée ci-dessous contre le disque). Le glossaire et
// « Divers » n'ont pas de page dédiée → ils pointent sur le manuel lui-même.
const ROUTES = {
  's-dashboard': 'dashboard.html',
  's-alertes': 'pages/notifications.html',
  's-stats': 'pages/statistiques.html',
  's-vehicules': 'pages/vehicules.html',
  's-amendes': 'pages/amendes.html',
  's-sinistres': 'pages/sinistres.html',
  's-factures': 'pages/factures.html',
  's-contrats': 'pages/contrats.html',
  's-budget': 'pages/budget.html',
  's-conducteurs': 'pages/conducteurs.html',
  's-controle': 'pages/controle.html',
  's-params': 'pages/parametres.html',
  's-divers': 'pages/manuel.html',
  's-calculs': 'pages/manuel.html#s-calculs',
};

// ——— utilitaires de texte ———
function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&agrave;/g, 'à')
    .replace(/&ccedil;/g, 'ç').replace(/&ocirc;/g, 'ô').replace(/&ucirc;/g, 'û');
}
function stripTags(html) {
  return decodeEntities(
    String(html || '')
      // retire les pastilles « Nouveau / Amélioré » (span stylé) pour ne pas polluer titre/texte
      .replace(/<span[^>]*>(?:Nouveau|Am[ée]lior[ée]|Mis à jour|Corrig[ée])<\/span>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}
function foldAccents(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
// retire un emoji / symbole de tête pour un titre propre, sans toucher au reste
function cleanTitre(t) {
  return String(t || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
}
// mots-clés : tokens significatifs (sans accents, ≥3 lettres), dédupliqués, plafonnés
const STOP = new Set(('le la les un une des de du au aux et ou for mais donc or ni car ce cet cette ces ' +
  'tu te toi ton ta tes se sa son ses on nous vous ils elles que qui quoi dont ou a as ai est sont ete ' +
  'avec sans sur sous dans pour par vers chez entre tout toute tous toutes plus moins tres quand comme si ' +
  'il elle je ne pas plus leur leurs mon ma mes notre nos votre vos peux peut peuvent fait faire quand').split(/\s+/));
function motsCles(txt) {
  const seen = new Set();
  const out = [];
  for (const w of foldAccents(txt).split(/[^a-z0-9]+/)) {
    if (w.length < 3 || STOP.has(w) || seen.has(w)) continue;
    seen.add(w); out.push(w);
    if (out.length >= 40) break;
  }
  return out;
}

// ——— extraction d'un bloc <div class="X"> …équilibré… </div> à partir d'un index ———
function readBalancedDiv(html, startIdx) {
  // startIdx = index du '<div' ouvrant. Renvoie { inner, end }.
  const openTagEnd = html.indexOf('>', startIdx);
  if (openTagEnd < 0) return null;
  let depth = 1, i = openTagEnd + 1;
  const reTok = /<\/?div\b[^>]*>/g;
  reTok.lastIndex = i;
  let m;
  while ((m = reTok.exec(html)) !== null) {
    if (m[0].slice(0, 2) === '</') { depth--; if (depth === 0) { return { inner: html.slice(openTagEnd + 1, m.index), end: reTok.lastIndex }; } }
    else depth++;
  }
  return null;
}

function build() {
  const html = fs.readFileSync(MANUEL, 'utf8');
  const entries = [];
  const sectionsMeta = [];
  const warnings = [];

  // Découpe par section <details class="acc" id="s-xxx"> … jusqu'au prochain id="s-" ou fin.
  const secRe = /<details[^>]*\bid="(s-[a-z0-9]+)"[^>]*>/gi;
  const marks = [];
  let sm;
  while ((sm = secRe.exec(html)) !== null) marks.push({ id: sm[1], start: sm.index, bodyStart: secRe.lastIndex });
  marks.forEach((mk, idx) => {
    const end = idx + 1 < marks.length ? marks[idx + 1].start : html.length;
    const block = html.slice(mk.bodyStart, end);
    const sumM = block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const module = sumM ? stripTags(sumM[1]).replace(/\s*[\u25BC\u25BE\u2304]\s*$/, '').trim() : mk.id;
    const route = ROUTES[mk.id] || null;
    if (!route) warnings.push('Section sans route : ' + mk.id);
    sectionsMeta.push({ id: mk.id, module, route });

    // man-item de la section (extraction équilibrée pour tolérer un éventuel <div> imbriqué)
    let cur = ''; // sous-titre courant (dernier .man-t rencontré)
    const itemRe = /<div class="man-(item|t|zone)"/g;
    let im;
    let n = 0;
    while ((im = itemRe.exec(block)) !== null) {
      const kind = im[1];
      const bal = readBalancedDiv(block, im.index);
      if (!bal) continue;
      itemRe.lastIndex = bal.end; // saute au-delà du bloc équilibré
      if (kind === 't') { cur = stripTags(bal.inner); continue; }
      if (kind === 'zone') { continue; } // conteneur : ses man-item/man-t internes seront repris par la boucle
      // kind === 'item'
      const bM = bal.inner.match(/<b>([\s\S]*?)<\/b>/i);
      const titre = cleanTitre(stripTags(bM ? bM[1] : (cur || module)));
      const texte = stripTags(bal.inner);
      if (!texte || texte.length < 12) continue;
      n++;
      entries.push({
        id: mk.id + '-' + n,
        section: mk.id,
        module,
        route,
        sousTitre: cur || null,
        titre: titre || (cur || module),
        texte,
        motsCles: motsCles(titre + ' ' + (cur || '') + ' ' + texte),
      });
    }
  });

  // Validation des routes : le fichier de page doit exister (pas de lien inventé).
  const routesVues = {};
  for (const s of sectionsMeta) {
    if (!s.route) continue;
    const f = s.route.split('#')[0];
    if (routesVues[f] === undefined) routesVues[f] = fs.existsSync(path.join(ROOT, f));
    if (!routesVues[f]) warnings.push('Route inexistante : ' + s.route + ' (section ' + s.id + ')');
  }

  const kb = {
    build: new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    generatedFrom: 'pages/manuel.html',
    note: 'Généré par scripts/build-assistant-kb.mjs — NE PAS éditer à la main. Source = le manuel.',
    sections: sectionsMeta,
    entries,
  };
  return { kb, warnings };
}

// Sérialisation stable (clé build EXCLUE du calcul de péremption : seul le contenu dérivé du manuel compte).
export function serialize(kb) {
  const stable = { generatedFrom: kb.generatedFrom, note: kb.note, sections: kb.sections, entries: kb.entries };
  return JSON.stringify(stable, null, 0);
}
export function buildKb() { return build(); }

// Exécution directe : écrit le fichier.
if (import.meta.url === 'file://' + process.argv[1]) {
  const { kb, warnings } = build();
  fs.writeFileSync(OUT, serialize(kb) + '\n');
  const kb2 = JSON.parse(serialize(kb));
  console.log('✓ assistant-kb.json : ' + kb2.entries.length + ' entrées, ' + kb2.sections.length + ' sections.');
  if (warnings.length) { console.warn('⚠ ' + warnings.length + ' avertissement(s) :'); warnings.forEach(w => console.warn('  - ' + w)); }
  if (warnings.some(w => /Route inexistante/.test(w))) { console.error('✗ Route(s) de page inexistante(s) — corrige ROUTES.'); process.exit(1); }
}

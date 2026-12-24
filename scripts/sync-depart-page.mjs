#!/usr/bin/env node
// Recopie le script inline « pp-depart » (scripts/depart-page.inline.js) dans CHAQUE page de l'application — celles
// qui chargent supabase-client.js — juste après le bloc « pp-build », donc avant tout autre script de la page.
// Source UNIQUE : on modifie le modèle, puis on relance ce script. check-bugs.mjs échoue si une page n'a pas la
// copie à jour (sans elle, la page ne sait pas à quelle société elle appartient et n'affiche rien).
//   node scripts/sync-depart-page.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlPages } from './sync-sidebar-prerender.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const template = () => readFileSync(join(ROOT, 'scripts', 'depart-page.inline.js'), 'utf8').trim();
export const BLOCK_RE = /<script>\/\* pp-depart [\s\S]*?<\/script>/;
const BUILD_RE = /<script>\/\* pp-build \*\/[\s\S]*?<\/script>/;
// Page de l'application = page connectée à la base (balise script, pas un simple commentaire).
export const estPageApp = (html) => /<script[^>]+src="[^"]*supabase-client\.js/.test(html);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tpl = template();
  let changed = 0;
  for (const p of htmlPages()) {
    const html = readFileSync(p, 'utf8');
    if (!estPageApp(html)) continue;
    let next;
    if (BLOCK_RE.test(html)) next = html.replace(BLOCK_RE, () => tpl);
    else if (BUILD_RE.test(html)) next = html.replace(BUILD_RE, (m) => m + '\n' + tpl);
    else { console.warn('⚠️  bloc pp-build introuvable dans ' + p); continue; }
    if (next !== html) { writeFileSync(p, next); changed++; console.log('✓ ' + p.replace(ROOT + '/', '')); }
  }
  console.log(changed ? `\n${changed} page(s) mise(s) à jour.` : 'Toutes les pages sont déjà à jour.');
}

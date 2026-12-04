#!/usr/bin/env node
// Recopie le script inline de préparation du menu (scripts/sidebar-prerender.inline.js) dans CHAQUE page
// qui a une barre latérale (.fp-sidebar), juste après son </nav>. Source UNIQUE : on modifie le modèle,
// puis on relance ce script. check-bugs.mjs échoue si une page a une copie différente du modèle.
//   node scripts/sync-sidebar-prerender.mjs
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATE_PATH = join(ROOT, 'scripts', 'sidebar-prerender.inline.js');
export const template = () => readFileSync(TEMPLATE_PATH, 'utf8').trim();
// Ancienne et nouvelle versions du bloc : de son <script> d'ouverture jusqu'au </script> qui le ferme.
export const BLOCK_RE = /<script>\/\* Sidebar : (?:reconstruit la barre|affiche la barre DANS SON ÉTAT FINAL)[\s\S]*?<\/script>/;

export function htmlPages() {
  const out = [];
  for (const dir of ['', 'pages']) {
    const d = join(ROOT, dir);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) if (f.endsWith('.html')) out.push(join(d, f));
  }
  return out;
}
// Une page a-t-elle une barre latérale applicative ?
export const hasSidebar = (html) => /<aside class="fp-sidebar[\s"]/.test(html);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tpl = template();
  let changed = 0;
  for (const p of htmlPages()) {
    let html = readFileSync(p, 'utf8');
    if (!hasSidebar(html)) continue;
    let next;
    if (BLOCK_RE.test(html)) next = html.replace(BLOCK_RE, () => tpl);
    else {
      const a = html.search(/<aside class="fp-sidebar[\s"]/);
      const n = html.indexOf('</nav>', a);
      if (n < 0) { console.warn('⚠️  </nav> introuvable dans ' + p); continue; }
      next = html.slice(0, n + 6) + '\n    ' + tpl + html.slice(n + 6);
    }
    if (next !== html) { writeFileSync(p, next); changed++; console.log('✓ ' + p.replace(ROOT + '/', '')); }
  }
  console.log(changed ? `\n${changed} page(s) mise(s) à jour.` : 'Toutes les pages sont déjà à jour.');
}

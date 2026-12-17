#!/usr/bin/env node
// ============================================================
// Orchestrateur unique des contrôles — Parc Pilot
//   node scripts/run-all-checks.mjs            → tout (check-bugs + calculs + unitaires + Playwright)
//   node scripts/run-all-checks.mjs --no-e2e   → sans Playwright (CI « controles », zéro dépendance)
//   npm test                                   → alias de la version complète
//
// ⚠️ IMPORTANT : les tests unitaires sont découverts par GLOB (tests/unit/*.mjs), PAS listés à la main.
// Donc un NOUVEAU test de non-régression bloque le déploiement TOUT SEUL, sans toucher à la CI.
// (C'était le trou n°1 : 14 tests existaient sans jamais tourner en CI.)
//
// Sort en code 1 si un seul contrôle échoue → la PR ne peut pas être fusionnée (branche main protégée).
// ============================================================
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const noE2e = process.argv.includes('--no-e2e');
const onlyE2e = process.argv.includes('--e2e-only');

const results = [];
function run(label, cmd, args, opts = {}) {
  process.stdout.write(`\n\x1b[1m▶ ${label}\x1b[0m\n`);
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', encoding: 'utf8', ...opts });
  const ok = r.status === 0 && !r.error;
  results.push({ label, ok, ms: Date.now() - t0, err: r.error ? String(r.error.message || r.error) : (ok ? '' : `code ${r.status}`) });
  return ok;
}

// --- Contrôles Node (zéro dépendance) ---
if (!onlyE2e) {
  run('Contrôle statique (check-bugs)', 'node', ['scripts/check-bugs.mjs', '.']);
  run('Tests des calculs (test-calculs)', 'node', ['scripts/test-calculs.mjs']);

  // Glob de TOUS les tests unitaires (tri alpha, déterministe).
  const unitDir = join(ROOT, 'tests', 'unit');
  const unitFiles = existsSync(unitDir)
    ? readdirSync(unitDir).filter(f => f.endsWith('.mjs')).sort()
    : [];
  for (const f of unitFiles) run(`unit/${f}`, 'node', [`tests/unit/${f}`]);
}

// --- Playwright (navigateur requis) ---
if (!noE2e) {
  // Ne lance Playwright que s'il est installé (sinon on l'indique sans faire échouer le lot Node).
  const hasPw = existsSync(join(ROOT, 'node_modules', '@playwright', 'test'));
  if (hasPw) run('Playwright (smoke + flux E2E)', 'npx', ['playwright', 'test']);
  else {
    process.stdout.write('\n\x1b[33m⚠ Playwright non installé (npm ci + npx playwright install chromium) — étape E2E ignorée en local.\x1b[0m\n');
    results.push({ label: 'Playwright', ok: true, ms: 0, err: 'ignoré (non installé)' });
  }
}

// --- Récapitulatif ---
const fails = results.filter(r => !r.ok);
process.stdout.write('\n' + '═'.repeat(60) + '\n');
for (const r of results) {
  const tag = r.ok ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
  process.stdout.write(`${tag} ${r.label}${r.err ? '  — ' + r.err : ''}${r.ms ? '  (' + r.ms + 'ms)' : ''}\n`);
}
process.stdout.write('═'.repeat(60) + '\n');
if (fails.length) {
  process.stdout.write(`\x1b[31m${fails.length} contrôle(s) en échec sur ${results.length}.\x1b[0m\n`);
  process.exit(1);
}
process.stdout.write(`\x1b[32mTout est vert (${results.length} contrôles).\x1b[0m\n`);

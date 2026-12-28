// Relecture finale (28/12), point 18 : Échap ne répond qu'au message du dessus. Le reste (barre de défilement, « Suivi flotte ») : audit-28-12-p.spec.js.
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const lire = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const app = lire('assets/js/app.js');

// 1. Le message visé : le dernier ouvert encore sans réponse (un message répondu reste affiché 150 ms, il ne compte plus).
const src = app.match(/const _fpMessage = .*;/)[0];
const message = (liste) => new Function('document', src + ' return _fpMessage();')({ querySelectorAll: () => liste });
const m = (n, ouvert = true) => ({ n, _annuler: ouvert ? () => n : null });
assert.equal(message([]), null);
assert.equal(message([m(1), m(2)]).n, 2);
assert.equal(message([m(1), m(2, false)]).n, 1);
assert.equal(message([m(1, false)]), null);

// 2. Le message passe avant toute fenêtre, dans le tout premier garde (window, capture).
const garde = app.slice(app.indexOf("window.addEventListener('keydown'"), app.indexOf('const couches = _fpCouches(true); if (!couches.length) return;'));
assert.match(garde, /'\.fp-dlg-backdrop'\)\) \{ fait\(\);/);

// 3. Pages sans app.js : leur message (.pp-dlg-bk) arrête lui aussi Échap.
const pages = readdirSync(new URL('../../', import.meta.url)).filter((f) => f.endsWith('.html') && lire(f).includes("className='pp-dlg-bk'"));
assert.deepEqual(pages.sort(), ['login.html', 'prospects.html']);
for (const p of pages) assert.match(lire(p), /e\.key==='Escape'\)\{e\.preventDefault\(\);e\.stopImmediatePropagation\(\);/, p);
console.log('✓ audit-28-12-p : Échap et messages');

// Contrats → Archive : IMPORT DE DOSSIERS (arborescence conservée) + bilan + reprise des échecs sans doublon.
// Teste le VRAI module (archiveDocsModule de pages/contrats.html) chargé dans un navigateur, avec un jeton
// factice (data.js/cache) — AUCUNE donnée de prod touchée : FP.uploadScan et le stockage sont stubbés.
// Couvre : (1) rendu de l'arborescence (dossier → sous-dossier → fichiers) + repli/dépli + recherche ;
//          (2) dépôt d'un dossier (nom + nb fichiers + société figée), fichier refusé pré-signalé ;
//          (3) bilan « N archivés · M non importés » + Relancer les échecs SANS dupliquer les réussis.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

// Prépare la page : droits d'édition + upload stubbé (échec ciblé) + archiveDocs vide.
async function setup(page) {
  await page.addInitScript(AUTH);
  await page.goto('/pages/contrats.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && FP._arcdocTest && FP.settings && FP.importScope, null, { timeout: 15000 });
  await page.evaluate(() => {
    FP.isAdmin = () => true; FP.isGestionnaire = () => true;   // droits de dépôt
    window.__up = { n: 0, failNames: [] };                     // compteur + noms à faire échouer
    FP.uploadScan = async (file) => {
      window.__up.n++;
      if (window.__up.failNames.includes(file.name)) throw new Error('Failed to fetch');   // échec réseau simulé
      return 'scans/societes/pxp/archives/' + Date.now() + '-' + file.name;
    };
    // Réglages FIGÉS en mémoire : empêche un chargement serveur tardif (stub réseau) d'écraser archiveDocs
    // pendant le test. (Le vrai chemin importScope/stamp est couvert par isolation-import.spec.js.)
    const real = (FP.settings.get && FP.settings.get()) || {};
    const mem = Object.assign({}, real, { archiveDocs: {} });
    FP.settings.get = () => mem;
    FP.settings.save = () => Promise.resolve();
  });
}

const docsCount = (page) => page.evaluate(() => Object.keys((FP.settings.get().archiveDocs) || {}).length);
const docsNamed = (page, fn) => page.evaluate((fn) => Object.values((FP.settings.get().archiveDocs) || {}).filter(d => d.fileName === fn).length, fn);

test('arborescence : dossier → sous-dossier → fichiers, repli/dépli + recherche', async ({ page }) => {
  await setup(page);
  // Seed : 2 docs dans « Dossier A » (un à la racine, un en sous-dossier) + 1 fichier libre.
  await page.evaluate(() => {
    const s = FP.settings.get();
    s.archiveDocs = {
      d1: { id: 'd1', name: 'Attestation', categorie: 'Contrat', annee: 2026, url: 'u1', fileName: 'att.pdf', folder: 'Dossier A', path: 'Dossier A', folderId: 'F1', createdAt: '2026-01-01' },
      d2: { id: 'd2', name: 'Annexe', categorie: 'Contrat', annee: 2026, url: 'u2', fileName: 'annexe.pdf', folder: 'Dossier A', path: 'Dossier A/Sous', folderId: 'F1', createdAt: '2026-01-02' },
      d3: { id: 'd3', name: 'Courrier libre', categorie: 'Courrier', annee: 2025, url: 'u3', fileName: 'courrier.pdf', folder: '', path: '', createdAt: '2025-06-01' },
    };
    FP.settings.save(s);
  });
  // Rend la section Archive visible (sans dépendre du chargement complet des onglets Contrats).
  await page.evaluate(() => { const c = document.getElementById('contrat-sections'); if (c) c.setAttribute('data-ctab', 'archive'); window.renderArchiveDocs(); });
  // Le dossier existe, replié par défaut, avec son compteur.
  const folder = page.locator('.arcdoc-folder[data-folder="Dossier A"]');
  await expect(folder).toHaveCount(1);
  await expect(folder).toHaveAttribute('data-open', '0');
  await expect(folder.locator('.arcdoc-folder-meta')).toContainText('2 doc');
  // Fichier libre visible hors dossier (groupe année).
  await expect(page.locator('#arcdoc-list')).toContainText('Courrier libre');
  // Déplier → les 2 docs + l'entête de sous-dossier « Sous » apparaissent.
  await folder.locator('.arcdoc-folder-head').click();
  await expect(folder).toHaveAttribute('data-open', '1');
  await expect(folder.locator('.arcdoc-subgrp')).toContainText('Sous');
  await expect(folder.locator('.arcdoc-row')).toHaveCount(2);
  // Recherche « Annexe » → dossier auto-déplié, seul le fichier correspondant reste.
  await page.fill('#arcdoc-search', 'Annexe');
  await page.evaluate(() => window.renderArchiveDocs());
  await expect(page.locator('.arcdoc-folder[data-folder="Dossier A"] .arcdoc-row')).toHaveCount(1);
  await expect(page.locator('#arcdoc-list')).toContainText('Annexe');
  await expect(page.locator('#arcdoc-list')).not.toContainText('Courrier libre');
});

test('dépôt dossier : société figée, fichier refusé, bilan + reprise SANS doublon', async ({ page }) => {
  await setup(page);
  // 3 fichiers dans « Lot » : a.pdf (racine), sub/b.pdf (sous-dossier), note.txt (format refusé).
  // a.pdf échouera au 1er dépôt (réseau) puis réussira à la reprise ; note.txt reste refusé (format).
  const r1 = await page.evaluate(async () => {
    const mk = (p, type) => { const f = new File(['x'], p.split('/').pop(), { type: type || 'application/pdf' }); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; };
    const files = [mk('Lot/a.pdf'), mk('Lot/sub/b.pdf'), mk('Lot/note.txt', 'text/plain')];
    window.__up.failNames = ['a.pdf'];                 // a.pdf échoue au 1er passage
    FP._arcdocTest.openDeposit(files);
    const stt = FP._arcdocTest.state();
    const nfiles = document.getElementById('arcdoc-nfiles').textContent;
    const folderInfoVisible = document.getElementById('arcdoc-folderinfo').style.display !== 'none';
    const folderNameVal = (document.getElementById('arcdoc-foldername') || {}).value || '';   // nom de dossier éditable (prérempli)
    const nRows = document.querySelectorAll('#arcdoc-files .arcdoc-frow').length;
    const koPre = Array.from(document.querySelectorAll('#arcdoc-files .ad-ko-tag')).map(e => e.textContent).join('|');
    await FP._arcdocTest.doDeposit();
    const socName = document.getElementById('arcdoc-soc-name').textContent;
    const retryVisible = document.getElementById('arcdoc-retry').style.display !== 'none';
    const statusTxt = document.getElementById('arcdoc-status').textContent;
    return { folderLabel: stt.folderLabel, nfiles, folderInfoVisible, folderNameVal, nRows, koPre, socName, retryVisible, statusTxt };
  });
  expect(r1.folderLabel).toBe('Lot');
  expect(r1.nfiles).toContain('3 fichiers');
  expect(r1.folderInfoVisible).toBe(true);
  expect(r1.folderNameVal).toBe('Lot');   // le champ « Nom du dossier » est prérempli avec le nom d'origine
  expect(r1.nRows).toBe(3);
  expect(r1.koPre).toContain('format non pris en charge');   // note.txt refusé AVANT upload
  expect(r1.socName).toBe('PXP');                            // société de destination figée
  expect(r1.retryVisible).toBe(true);                        // il reste des échecs réessayables (a.pdf)
  expect(r1.statusTxt).toContain('1 archivé');               // seul b.pdf est passé
  expect(r1.statusTxt).toContain('2 non importés');          // a.pdf (réseau) + note.txt (format)

  expect(await docsCount(page)).toBe(1);                     // 1 seul doc écrit (b.pdf)
  expect(await docsNamed(page, 'b.pdf')).toBe(1);

  // Reprise : a.pdf réussit maintenant ; note.txt reste refusé. b.pdf NE DOIT PAS être re-déposé.
  const r2 = await page.evaluate(async () => {
    window.__up.failNames = [];                 // a.pdf réussit à la reprise
    const before = window.__up.n;
    await FP._arcdocTest.doDeposit();           // = clic « Relancer les échecs »
    return { statusTxt: document.getElementById('arcdoc-status').textContent, uploadsOnRetry: window.__up.n - before };
  });
  expect(r2.statusTxt).toContain('2 archivés');              // a.pdf + b.pdf
  expect(r2.statusTxt).toContain('1 non importé');           // note.txt (format, non réessayable)
  expect(r2.uploadsOnRetry).toBe(1);                         // SEUL a.pdf ré-uploadé (b.pdf pas retouché)

  expect(await docsCount(page)).toBe(2);                     // a.pdf + b.pdf, pas de doublon
  expect(await docsNamed(page, 'b.pdf')).toBe(1);            // b.pdf toujours unique
  expect(await docsNamed(page, 'a.pdf')).toBe(1);

  // Anti-doublon : un 3e dépôt du même lot n'ajoute rien (déjà archivé).
  const n3 = await page.evaluate(async () => { const before = window.__up.n; await FP._arcdocTest.doDeposit(); return window.__up.n - before; });
  expect(n3).toBe(0);
  expect(await docsCount(page)).toBe(2);
});

test('dossier : nom éditable au dépôt + renommage depuis l’archive (chemins réécrits, sous-dossiers conservés)', async ({ page }) => {
  await setup(page);
  // Dépôt d’un dossier « Lot » (a.pdf à la racine, sub/b.pdf) en RENOMMANT le dossier à la volée en « Attestations 2026 ».
  const r1 = await page.evaluate(async () => {
    const mk = (p) => { const f = new File(['x'], p.split('/').pop(), { type: 'application/pdf' }); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; };
    FP._arcdocTest.openDeposit([mk('Lot/a.pdf'), mk('Lot/sub/b.pdf')]);
    FP._arcdocTest.setFolderName('Attestations 2026');   // l’utilisateur édite le nom du dossier
    await FP._arcdocTest.doDeposit();
    const docs = Object.values(FP.settings.get().archiveDocs || {});
    return docs.map(d => ({ folder: d.folder, path: d.path, fn: d.fileName })).sort((a, b) => a.fn.localeCompare(b.fn));
  });
  // Le nom saisi prime, l’arborescence (sous-dossier) est réécrite dessous.
  expect(r1.find(d => d.fn === 'a.pdf').folder).toBe('Attestations 2026');
  expect(r1.find(d => d.fn === 'a.pdf').path).toBe('Attestations 2026');
  expect(r1.find(d => d.fn === 'b.pdf').folder).toBe('Attestations 2026');
  expect(r1.find(d => d.fn === 'b.pdf').path).toBe('Attestations 2026/sub');

  // Renommage depuis l’archive : « Attestations 2026 » → « Dossier RH ». Tous les docs suivent, PDF (url) inchangés.
  const r2 = await page.evaluate(async () => {
    const urlsBefore = Object.values(FP.settings.get().archiveDocs || {}).map(d => d.url).sort();
    await FP._arcdocTest.renameFolder('Attestations 2026', 'Dossier RH');   // nom forcé (saute l’invite)
    const docs = Object.values(FP.settings.get().archiveDocs || {});
    const urlsAfter = docs.map(d => d.url).sort();
    return {
      folders: docs.map(d => d.folder),
      paths: docs.map(d => d.path).sort(),
      urlsSame: JSON.stringify(urlsBefore) === JSON.stringify(urlsAfter),
    };
  });
  expect(r2.folders.every(f => f === 'Dossier RH')).toBe(true);
  expect(r2.paths).toEqual(['Dossier RH', 'Dossier RH/sub']);
  expect(r2.urlsSame).toBe(true);   // les PDF ne bougent pas (liens/métadonnées conservés)
});

test('drop d’un dossier : PAS de faux « type de fichier non accepté » (zone opt-out du drop global)', async ({ page }) => {
  await setup(page);
  // Garde-fou DOM : la zone Archive doit opter-out du handler de drop GLOBAL d’app.js (sinon double
  // traitement : dossier via le handler Archive + fichier via le handler global → faux message de rejet).
  const hasOptOut = await page.evaluate(() => {
    const z = document.getElementById('arcdoc-drop');
    return !!(z && z.hasAttribute('data-no-fp-drop'));
  });
  expect(hasOptOut).toBe(true);

  // Simule le dépôt d’un fichier sur la zone et vérifie que le TOAST GLOBAL « pas accepté » ne part JAMAIS.
  const r = await page.evaluate(async () => {
    const msgs = [];
    const realToast = FP.toast; FP.toast = (m) => { msgs.push(String(m || '')); };
    try {
      const zone = document.getElementById('arcdoc-drop');
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'releve.pdf', { type: 'application/pdf' }));
      const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
      zone.dispatchEvent(ev);                 // bulle jusqu’au handler global (document) ET au handler Archive
      await new Promise(r => setTimeout(r, 60));
    } finally { FP.toast = realToast; }
    return { msgs, rejet: msgs.some(m => /pas accepté/i.test(m)) };
  });
  expect(r.rejet).toBe(false);   // le handler global IGNORE la zone (data-no-fp-drop) → aucun faux rejet
});

test('bouton « Ajouter un dossier » : utilise showDirectoryPicker (vrai sélecteur de dossier) → arborescence conservée', async ({ page }) => {
  await setup(page);
  // On STUBE le vrai sélecteur de dossier (impossible à automatiser nativement) : un dossier « Attestations »
  // avec un PDF à la racine + un PDF dans un sous-dossier. On vérifie que le clic bouton ouvre « Classer »
  // avec le bon nom de dossier et l'arborescence (chemins) conservée.
  const r = await page.evaluate(async () => {
    const mkFile = (nm) => new File(['x'], nm, { type: 'application/pdf' });
    const fileEntry = (nm) => ({ kind: 'file', getFile: async () => mkFile(nm) });
    const dirEntry = (nm, children) => ({ kind: 'directory', name: nm, entries: async function* () { for (const [k, v] of children) yield [k, v]; } });
    const root = dirEntry('Attestations', [
      ['a.pdf', fileEntry('a.pdf')],
      ['sub', dirEntry('sub', [['b.pdf', fileEntry('b.pdf')]])],
    ]);
    window.showDirectoryPicker = async () => root;   // stub du vrai sélecteur
    document.getElementById('arcdoc-browse-folder').click();
    await new Promise(r => setTimeout(r, 120));
    const open = document.getElementById('arcdoc-ov').classList.contains('open');
    const nfiles = document.getElementById('arcdoc-nfiles').textContent;
    const folderName = (document.getElementById('arcdoc-foldername') || {}).value || '';
    return { open, nfiles, folderName };
  });
  expect(r.open).toBe(true);                 // la fenêtre « Classer » s'ouvre (le bouton n'est plus un cul-de-sac)
  expect(r.nfiles).toContain('2 fichiers');  // les 2 PDF (racine + sous-dossier) détectés
  expect(r.folderName).toBe('Attestations'); // nom du dossier prérempli
});

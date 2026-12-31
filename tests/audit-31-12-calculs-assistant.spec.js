// AUDIT DU 31/12 (A12) — L'assistant (moteur du site, sans IA) répond juste, ou dit qu'il ne sait pas : jamais à côté avec assurance.
// « Loyer mensuel total » donnait les dépenses TotalEnergies. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { compte, CEO } from './fixtures/fausse-base.js';
import { QUESTIONS, DONNEES, poser } from './fixtures/assistant-questions.js';

const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
const demander = (page, q) => page.evaluate(async (q) => { const a = await FP.assistant.ask(q, {}); return { ok: a.ok, texte: a.ok ? a.t + ' ' + a.v : a.message, tout: JSON.stringify(a) }; }, q);

for (const [nom, profil] of [['admin', undefined], ['gestionnaire', compte('SOC-A')], ['CEO', CEO]]) test(QUESTIONS.length + ' questions : bonne réponse ou « je ne sais pas », toujours avec les données de la société ouverte (' + nom + ')', async ({ page, context }) => {
  await poser(page, context, profil); const faux = [];
  for (const [q, attendu] of QUESTIONS) {
    const r = await demander(page, q), t = net(r.texte);
    if (attendu ? !(r.ok && attendu.test(t)) : r.ok || !/je ne sais pas|je n’ai pas trouvé/i.test(t)) faux.push(q + ' → ' + (r.ok ? '' : '(ne sait pas) ') + t);
    if (/77\D?7\d\d|5\D?555|750|Zoé|SOC-B|999/.test(net(r.tout))) faux.push('AUTRE SOCIÉTÉ ou contrat futur : ' + q + ' → ' + t);
  }
  expect(faux).toEqual([]);
});

test('Le leasing de l’assistant, de Contrats et du rapport : même nombre, même loyer', async ({ page, context }) => {
  await poser(page, context, undefined, { ...DONNEES, lease_contracts: DONNEES.lease_contracts.filter((c) => c.id !== 'SOC-A3') });
  const r = await page.evaluate(async () => ({ ia: await FP.assistant._execTool('leasing', {}), mois: FP.leasingMois('2026-12', FP_DATA), an: FP.leasingAnnuelFlotte(FP_DATA) / 12 }));
  expect(net(r.ia.valeur)).toBe('2 véhicules en leasing · 610 € par mois'); expect([r.mois.nb, r.mois.loyer, r.an]).toEqual([2, 610, 610]);
});

test('Dans la bulle : « je ne sais pas » garde un lien utile, et l’aide du manuel répond toujours', async ({ page, context }) => {
  await poser(page, context);
  const h = await page.evaluate(async () => FP.assistant._renderAnswer(await FP.assistant.ask('assurance de ZZ-101-ZZ', {}))); expect(h).toContain('Je ne sais pas encore'); expect(h).toContain('vehicules.html?immat=ZZ-101-ZZ');
  for (const q of ['comment ajouter un véhicule ?', 'où attribuer une carte carburant ?', 'à quoi sert le budget ?', 'comment calculer le loyer total ?', 'carte grise', 'état des lieux']) expect((await demander(page, q)).ok, q).toBe(true);
});

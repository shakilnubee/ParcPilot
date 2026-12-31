#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — GUICHET DES RÉSERVATIONS (fp_reserver) — STAGING uniquement
// ============================================================================
//  Avec les deux comptes de test (TEST-A, TEST-B), exactement comme le fait l'application :
//    1) huit réservations du même créneau AU MÊME INSTANT : une seule passe ; le créneau qui suit est permis ;
//    2) une demande en attente tient son créneau ; acceptée deux fois en même temps : une seule réservation ;
//    3) raccourcir passe, allonger sur un créneau pris est refusé ; appel rejoué : pas de double ;
//    4) ISOLATION : TEST-B ne réserve rien chez TEST-A ; un visiteur non connecté est refusé.
//  Véhicule de test « ZR… » ; ce que le test ajoute est retiré à la fin. ⚠️ Refuse de tourner contre la production.
//  Variables : STAGING_URL, STAGING_PUBLISHABLE_KEY, TEST_A_*/TEST_B_* (EMAIL, PASSWORD)
//  Code de sortie : 0 = OK, 1 = échec, 2 = test impossible.
// ============================================================================
const URL_ = (process.env.STAGING_URL || '').replace(/\/$/, ''), KEY = process.env.STAGING_PUBLISHABLE_KEY || '';
const A = [process.env.TEST_A_EMAIL, process.env.TEST_A_PASSWORD], B = [process.env.TEST_B_EMAIL, process.env.TEST_B_PASSWORD];
if (!URL_ || !KEY || ![...A, ...B].every(Boolean)) { console.log('⚠️  Variables manquantes : test impossible.'); process.exit(2); }
if (URL_.includes('tzjuptlzoywjeigmyfuj')) { console.log('⛔ Ce test écrit dans la base : jamais sur la production.'); process.exit(2); }

let echecs = 0; const verifier = (vrai, m, vu) => { console.log((vrai ? '   ✅ ' : '   ❌ ') + m + (vrai ? '' : ' — reçu : ' + JSON.stringify(vu))); if (!vrai) echecs++; };
async function api(compte) {
  const H = { apikey: KEY, 'Content-Type': 'application/json' };
  if (compte) {
    const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: 'POST', headers: H, body: JSON.stringify({ email: compte[0], password: compte[1] }) }), d = await r.json().catch(() => ({}));
    if (!d.access_token) throw new Error('connexion impossible (HTTP ' + r.status + ')'); H.Authorization = 'Bearer ' + d.access_token;
  }
  return async (methode, chemin, corps) => { const r = await fetch(`${URL_}/rest/v1/${chemin}`, { method: methode, headers: H, body: corps ? JSON.stringify(corps) : undefined }), t = await r.text(); let d = t; try { d = JSON.parse(t); } catch (e) {} return { ok: r.ok, status: r.status, data: d }; };
}
const X = Date.now().toString(36).toUpperCase(), PLAQUE = 'ZR' + X, SOC = 'TEST-A';
const resa = (n, h1, h2, o) => ({ id: 'T-' + X + '-' + n, vehicule: PLAQUE, personne: 'Test ' + n, debut: '2031-07-07', heureDebut: h1, fin: '2031-07-07', heureFin: h2, note: '', ...o });
const reserver = async (req, type, r, soc = SOC) => (await req('POST', 'rpc/fp_reserver', { p_societe: soc, p_type: type, p_resa: r }));
let a;
try {
  a = await api(A); const b = await api(B), anon = await api(null);
  const enBase = async () => (((await a('GET', `app_settings?select=data&id=eq.${SOC}`)).data[0] || {}).data.reservations || []).filter((r) => r.vehicule === PLAQUE);

  console.log('\n1) Au même instant');
  const L = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => reserver(a, 'ajouter', resa(n, '08:00', '10:00')))), bons = L.filter((r) => r.data && r.data.ok);
  verifier(L.every((r) => r.ok) && bons.length === 1 && (await enBase()).length === 1, 'huit à la fois : une seule enregistrée', L.map((r) => r.data));
  const non = L.find((r) => r.data && !r.data.ok); verifier(non && non.data.motif === 'pris' && non.data.conflits[0].qui === bons[0].data.resa.personne && Date.parse(non.data.conflits[0].debut) === Date.parse('2031-07-07T06:00:00Z'), 'le refus dit qui et quand (heure de Paris)', non);
  let r = await reserver(a, 'ajouter', resa('suite', '10:00', '12:00')); verifier(r.data.ok, 'créneau qui suit : permis', r.data);
  r = await reserver(a, 'ajouter', resa('suite', '10:00', '12:00')); verifier(r.data.ok && (await enBase()).length === 2, 'appel rejoué : pas de double', r.data);

  console.log('\n2) Demandes en attente');
  const dem = (n, d, f) => ({ id: 'T-' + X + '-D' + n, vehicule_id: 'T-' + X, immat: PLAQUE, demandeur_nom: 'Demandeur ' + n, motif: 'essai', debut: d, fin: f });
  r = await reserver(a, 'demande', dem(1, '2031-07-07T08:30:00Z', '2031-07-07T09:00:00Z')); verifier(r.data.motif === 'pris', 'sur une réservation confirmée : refusée', r.data);
  const D = await Promise.all([2, 3].map((n) => reserver(a, 'demande', dem(n, '2031-07-08T08:00:00Z', '2031-07-08T09:00:00Z')))); verifier(D.filter((x) => x.data.ok).length === 1, 'deux demandes à la fois : une seule', D.map((x) => x.data));
  const id = 'T-' + X + '-D' + (D[0].data.ok ? 2 : 3);
  r = await reserver(a, 'ajouter', resa('dessus', '10:30', '11:30', { debut: '2031-07-08', fin: '2031-07-08' })); verifier(r.data.motif === 'pris' && r.data.conflits[0].type === 'demande', 'le gestionnaire ne passe pas par-dessus', r.data);
  const ac = await Promise.all([1, 2].map((n) => reserver(a, 'accepter', { id: 'T-' + X + '-A' + n, demande: id }))), e = (await enBase()).filter((x) => x.resaId === id);
  verifier(ac.filter((x) => x.data.ok).length === 1 && e.length === 1 && e[0].heureDebut === '10:00' && e[0].debut === '2031-07-08', 'acceptée deux fois à la fois : une seule réservation, à 10 h', [ac.map((x) => x.data), e]);

  console.log('\n3) Modifier');
  r = await reserver(a, 'modifier', resa('suite', '10:30', '12:00')); verifier(r.data.ok, 'raccourcir : accepté', r.data);
  r = await reserver(a, 'modifier', resa('suite', '09:30', '12:00')); verifier(r.data.motif === 'pris', 'allonger sur un créneau pris : refusé', r.data);
  r = await reserver(a, 'modifier', resa('inconnue', '20:00', '21:00')); verifier(r.data.motif === 'absente', 'supprimée entre-temps : pas recréée', r.data);

  console.log('\n4) Isolation');
  r = await reserver(b, 'ajouter', resa('intrus', '20:00', '21:00')); verifier(!(r.data || {}).ok && !(await enBase()).some((x) => /intrus/.test(x.id)), 'TEST-B ne réserve rien chez TEST-A', r.data);
  r = await reserver(anon, 'ajouter', resa('anonyme', '20:00', '21:00')); verifier(!r.ok, 'visiteur non connecté : refusé', r);
} catch (err) { console.log('   ❌ ' + err.message); echecs++; }
finally {
  // Retire seulement ce que ce test a ajouté (relu juste avant, écrit si personne n'a modifié la ligne entre-temps). Une fausse réservation gardée évite le refus « liste vidée d'un coup ».
  try {
    await a('DELETE', `reservations?societe=eq.${SOC}&id=like.T-${X}-*`);
    for (let i = 0; i < 5; i++) {
      const l = (await a('GET', `app_settings?select=data,rev&id=eq.${SOC}`)).data[0], reste = (l.data.reservations || []).filter((x) => x.vehicule !== PLAQUE);
      await a('PATCH', `app_settings?id=eq.${SOC}&rev=eq.${l.rev}`, { data: { ...l.data, reservations: reste.length ? reste : [{ id: 'T-TEMOIN', vehicule: 'ZR-TEMOIN', personne: 'Témoin', debut: '2020-01-01', fin: '2020-01-01' }] } });
      const vu = (await a('GET', `app_settings?select=data&id=eq.${SOC}`)).data[0].data.reservations || []; if (!vu.some((x) => x.vehicule === PLAQUE)) break;
    }
  } catch (err) { console.log('   ⚠️ nettoyage incomplet : ' + err.message); }
}
console.log(echecs ? `\n❌ ${echecs} échec(s).` : '\n✅ Guichet des réservations : tout est bon.'); process.exit(echecs ? 1 : 0);

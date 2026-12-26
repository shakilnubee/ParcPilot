/* COPIE de supabase/functions/_shared/regles-mails.mjs : ne pas modifier ici, lancer node scripts/build-min.mjs */
(function () {
/* ============================================================
   PARC PILOT — MAILS À NE PLUS PROPOSER : une règle = ce que l'utilisateur a décidé en cliquant « Retirer ».
   SOURCE UNIQUE, pure (ni réseau, ni base, ni IA), utilisée par le serveur (gmail-actions, à chaque récupération) ET par le site
   (assets/js/regles-mails.js, copie fabriquée par scripts/build-min.mjs ; tests/unit/regles-mails.mjs refuse une copie périmée).

   Règle : { type: 'similaire' | 'expediteur', expediteur, objet, pieces: 'sans' | 'avec' | 'toutes', notification, domaine, actif }
     objet = l'objet du mail, ses parties variables remplacées par « … » (« … a besoin de votre validation pour une facture … »).
   Un mail « similaire » a le même expéditeur, un objet bâti pareil, la même sorte de message et la même présence de pièce jointe :
   une VRAIE facture du même expéditeur, avec son PDF, n'est donc pas écartée.
   ============================================================ */
const R = {};
const plat = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`´]/g, "'");
const mots = (s) => plat(s).replace(/…/g, ' … ').split(/[^a-z0-9…]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));   // singulier et pluriel se valent
// Mots outils : ils ne disent rien du sujet d'un mail.
const OUTILS = new Set('votre vos notre nos est sont a ont ete de du des la le les l d un une et en pour par sur au aux avec ce cette ces vous nous il elle je tu ne plus pas se sa son n no numero the your our i has have been of for to in on and is are ihr ihre unser ist sind hat der die das den dem und fur von zu mit eine ein su el los una es y con il lo gli e di per che bonjour hello'.split(' ').map((w) => (w.length > 3 ? w.replace(/s$/, '') : w))), porteur = (w) => w.length > 1 && !/^\d+$/.test(w) && !OUTILS.has(w);
const MOIS = /^(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)[,.:]?$/;   // « Newsletter Décembre 2026 » : le mois change d'un mail à l'autre
R.adresse = (s) => { const m = String(s || '').match(/[^\s<>"']+@[^\s<>"']+/); return (m ? m[0] : String(s || '')).toLowerCase().trim(); };

// Sorte de message, d'après l'objet et le début du texte ('' = rien de particulier).
R.notification = (m) => {
  const t = plat((m.objet || '') + ' ' + (m.extrait || '').slice(0, 300));
  return /validation|approuver|approbation|a valider|approval|approve|genehmig|freigabe/.test(t) ? 'validation' : /newsletter|lettre d'information|desabonn|desinscri|unsubscribe|nos offres|promotion/.test(t) ? 'publicite'
    : /\brappel\b|reminder|erinnerung/.test(t) ? 'rappel' : /confirmation|confirme|bestatigung/.test(t) ? 'confirmation' : '';
};
// Pièces d'un mail qui comptent (les images de signature « image001.png » n'en sont pas).
// Une « image001.jpg » lourde est une photo collée dans le mail (facture, dégâts), pas un logo.
R.aPiece = (m) => (m.pieces || []).some((p) => p && p.attachmentId && (Number(p.size) > 50000 || !/^(?:image\d{3}|outlook-.*)\.(?:png|jpe?g|gif)$/i.test(p.filename || '')));

// Plus longue suite de mots communs aux deux objets, dans l'ordre.
function communs(a, b) {
  const L = a.map(() => new Array(b.length + 1).fill(0)); L.push(new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? 1 + L[i + 1][j + 1] : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { out.push(i); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; } return out;
}
// Objet type d'un mail. Avec d'autres mails du même expéditeur, ce qui change de l'un à l'autre est la partie variable ; seul, on
// devine les parties variables à leur forme : nom d'une personne qui agit, nombres, dates, références, sigles.
R.objetType = (objet, autres) => {
  const T = String(objet || '').replace(/^(?:(?:re|fwd?|tr|aw|wg)\s*:\s*)+/i, '').trim().split(/\s+/).filter(Boolean), n = T.map((w) => mots(w).join(''));
  // Bâtis pareil : au moins trois mots PORTEURS DE SENS en commun, et les deux tiers des plus courts. « Votre facture est… » et « Votre
  // véhicule est… » n'ont que des mots outils en commun.
  const proches = (autres || []).map(mots).filter((b) => b.length && communs(n, b).length >= Math.max(3, Math.ceil(Math.max(n.length, b.length) * 0.6)) && communs(n, b).filter((i) => porteur(n[i])).length >= 3);
  let fixe = T.map(() => true);
  proches.forEach((b) => { const g = new Set(communs(n, b)); fixe = fixe.map((f, i) => f && (g.has(i) || !n[i])); });
  if (!proches.length || fixe.every(Boolean)) {
    fixe = T.map((w, i) => !(/\d/.test(w) || MOIS.test(plat(w)) || (/^[A-ZÀ-Ý&.-]{2,}[,.:]?$/.test(w) && !/^[A-ZÀ-Ý]{1,3}$/.test(w)) || (i > 0 && /^[A-ZÀ-Ý][a-zà-ÿ'-]+/.test(w) && !/[.:!?]$/.test(T[i - 1]) && /^[A-ZÀ-Ý]/.test(T[i + 1] || ''))));
    for (let i = 1; i < T.length; i++) if (/^[A-ZÀ-Ý]{1,3}$/.test(T[i]) && !fixe[i - 1] && /^[A-ZÀ-Ý]/.test(T[i - 1])) fixe[i] = false;   // « LOUEUR UN » : la suite d'un nom en capitales
    const v = T.findIndex((w) => /^(?:a|vous|has|needs|souhaite|demande|attend|est|hat|braucht|ha|necesita)$/i.test(w)); if (v > 0 && v <= 3 && T.slice(0, v).every((w) => /^[A-ZÀ-Ý]/.test(w))) for (let i = 0; i < v; i++) fixe[i] = false;
  }
  const out = []; T.forEach((w, i) => { if (fixe[i]) out.push(w); else if (out[out.length - 1] !== '…') out.push('…'); });
  return out.join(' ');
};
// Un objet est bâti comme l'objet type : au moins 80 % de ses mots fixes, dans l'ordre (tous s'il y en a trois ou moins).
R.objetSemblable = (type, objet) => {
  const f = mots(type).filter((w) => w !== '…'), o = mots(String(objet || '').replace(/^(?:(?:re|fwd?|tr|aw|wg)\s*:\s*)+/i, '')); if (!f.length) return false;
  const c = communs(f, o).length; if (f.length <= 3 ? c < f.length : c < Math.ceil(f.length * 0.8)) return false;
  return o.length - c <= 3 + 5 * (type.match(/…/g) || []).length;   // « … » remplace un nom ou un numéro, pas toute une phrase
};

// Règle proposée à partir du mail retiré. `file` = les autres mails déjà présents (pour trouver ce qui varie).
R.depuis = (m, type, file) => {
  const exp = R.adresse(m.from_email), du = (file || []).filter((x) => x.id !== m.id && R.adresse(x.from_email) === exp && R.aPiece(x) === R.aPiece(m));
  return type === 'expediteur' ? { type, expediteur: exp, objet: '', pieces: 'toutes', notification: '', domaine: m.domaine || '', actif: true }
    : { type: 'similaire', expediteur: exp, objet: R.objetType(m.objet, du.map((x) => x.objet)), pieces: R.aPiece(m) ? 'avec' : 'sans', notification: R.notification(m), domaine: m.domaine || '', actif: true };
};
// Objet trop pauvre pour reconnaître les suivants (« Votre véhicule … », « CT ») : la règle écarterait des mails sans rapport.
R.pauvre = (type) => { const t = String(type || ''), f = mots(t).filter((w) => w !== '…'); return f.filter(porteur).length < (t.includes('…') && !f.some((w) => /^(?:newsletter|infolettre)$/.test(w)) ? 2 : 1) || f.join('').length < 3; };   // « Newsletter n°12 » : un seul mot, mais sans danger
// SÉCURITÉ : amende, sinistre, contrat, document officiel. Jamais écartés par une règle, quelle qu'elle soit : ils se retirent un par un.
// Seule exception : les messages SANS pièce d'un loueur ou d'un assureur (publicités, rappels), retirés comme « similaires » par l'utilisateur.
R.PROTEGES = ['amende', 'sinistre', 'assurance', 'leasing', 'vehdoc', 'conddoc'];
R.OFFICIEL = /constat|amiable|sinistre|expertise|prise en charge|contrat|avenant|attestation|police|carte verte|carte grise|certificat|immatricul|permis|identite|sejour|contravention|amende|infraction|\bfps\b|\bavis\b|majoration|proces.?verbal|\bpv\b|controle technique|versicherung|fuhrerschein|zulassung|bussgeld|insurance|licen[cs]e|poliza|polizza|patente|siniestro|sinistro/;
R.important = (m) => R.PROTEGES.includes(m.domaine) || !!(m.dossier_ref && m.dossier_ref.numeroAvis) || (m.pieces || []).some((p) => p && p.attachmentId && R.OFFICIEL.test(plat(p.filename).replace(/[_.-]+/g, ' ')));
R.seulement = (m) => R.important(m) && !(['assurance', 'leasing'].includes(m.domaine) && !R.aPiece(m));   // ce mail-là ne se retire qu'à l'unité
R.correspond = (r, m) => {
  if (!r || r.actif === false || !r.expediteur || R.adresse(m.from_email) !== R.adresse(r.expediteur)) return false;
  if (R.important(m) && (R.seulement(m) || r.type !== 'similaire' || r.domaine !== m.domaine)) return false;
  if (r.type === 'similaire' && R.pauvre(r.objet)) return false;
  if (r.type === 'expediteur') return true;
  if (r.pieces === 'sans' && R.aPiece(m)) return false; if (r.pieces === 'avec' && !R.aPiece(m)) return false;
  return R.objetSemblable(r.objet, m.objet) && (!r.notification || R.notification(m) === r.notification);
};
R.trouver = (regles, m) => (regles || []).find((r) => R.correspond(r, m)) || null;
window.FP = window.FP || {}; window.FP.reglesMails = R;
})();

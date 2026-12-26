// MAIL AVEC PIÈCES JOINTES pour les essais. Une « pièce » = du texte ; « \f » sépare les pages. Le lecteur de PDF (chargé d'un
// serveur extérieur en vrai) est remplacé par un faux qui rend ce texte ; une pièce { scan: true } n'a pas de texte, comme une photo :
// seule l'IA (fausse elle aussi, o.ia) peut la lire. Données fictives (plaques « ZZ… »).
const B64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const PDFJS = `window.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: ({ data }) => ({ promise: (async () => {
  const t = new TextDecoder().decode(data), P = t.startsWith('SCAN') ? [''] : t.split('\\f');
  return { numPages: P.length, destroy() {}, getPage: async (n) => ({ getTextContent: async () => ({ items: P[n - 1].split('\\n').map((s, i) => ({ str: s, transform: [1, 0, 0, 1, 40, 800 - i * 14] })) }),
    getViewport: ({ scale }) => ({ width: 595 * scale, height: 842 * scale }),
    render: ({ canvasContext: x, viewport: v }) => { x.fillStyle = '#fff'; x.fillRect(0, 0, v.width, v.height); x.fillStyle = '#234'; const k = v.width / 595; P[n - 1].split('\\n').forEach((s, i) => { x.font = 14 * k + 'px sans-serif'; x.fillText(s, 40 * k, (60 + i * 22) * k); }); return { promise: Promise.resolve(), cancel() {} }; } }) };
})() }) };`;

export function mail(id, pieces, plus = {}) {
  return { id: 'AV-' + id, message_id: id, societe: 'SOC-A', from_email: 's.exemple@assureur-exemple.de', objet: 'Fwd: Assurance automobile', extrait: 'Voici les documents.', domaine: 'sinistre', action: 'sinistre_piece', dossier_ref: {},
    statut: 'a_verifier', cree_le: '2026-12-22T15:42:00.000Z', recu_le: '2026-12-22T15:42:00.000Z', payload: {}, ...plus,
    pieces: pieces.map((p, i) => ({ filename: p.nom, attachmentId: id + '-pj' + i, type: null, mimeType: p.mime || 'application/pdf', kind: 'pdf', analysable: true, ...p.plus })) };
}
/** À donner à installerFausseBase ({ serveur }) : fichiers = { attachmentId: texte }, ia = (type demandé, texte) → réponse de l'IA. */
export const serveur = (fichiers, ia) => (nom, corps) => {
  if (nom === 'gmail-read' && corps.action === 'attachment') { const f = fichiers[corps.attachmentId]; return f == null ? { data: { ok: false, error: 'introuvable' }, error: null } : { data: { ok: true, dataB64: B64(f), mimeType: 'application/pdf' }, error: null }; }
  if (/^scan-doc$/i.test(nom)) { const t = Buffer.from(corps.fileBase64 || '', 'base64').toString('utf8'), r = ia && ia(corps.docType, t); return r ? { data: { ok: true, fields: r }, error: null } : { data: { ok: false, error: 'illisible' }, error: null }; }
  return null;
};
export const lecteurPdf = (context) => context.route(/pdfjs-dist.*pdf\.min\.js/, (r) => r.fulfill({ contentType: 'application/javascript', body: PDFJS }));

export const CONTRAT_DE = ['Assurance Exemple AG, Musterstrasse 1, 10115 Berlin\nVersicherungsschein\nKraftfahrzeugversicherung\nVersicherungsschein-Nr.: 406 30 000001\nAmtliches Kennzeichen: ZZ-901-ZZ\nVersicherungsbeginn: 02.11.2026\nAblauf: 01.01.2028\nJahresbeitrag inkl. Versicherungsteuer: 1.837,76 EUR',
  'Allgemeine Bedingungen\nIm Schadenfall rufen Sie bitte unsere Hotline an. Die Selbstbeteiligung beträgt 500,00 EUR.', 'Seite 3 der Bedingungen für die Versicherung',
  'Internationale Versicherungskarte\nGrüne Karte\nAmtliches Kennzeichen: ZZ-901-ZZ\nGültig vom 02.11.2026 bis 01.01.2028'].join('\f');
export const FACTURE_DE = 'Assurance Exemple AG\nBeitragsrechnung\nRechnungsnummer: 2026-000777\nRechnungsdatum: 05.11.2026\nVersicherungsschein-Nr.: 406 30 000001\nKennzeichen: ZZ-901-ZZ\nNettobetrag 1.544,34 EUR\nVersicherungsteuer 19 % 293,42 EUR\nGesamtbetrag 1.837,76 EUR';

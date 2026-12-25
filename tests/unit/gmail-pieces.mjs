/* ============================================================================
 *  Parc Pilot — PIÈCES JOINTES GMAIL : détection UNIVERSELLE (tous formats)
 * ----------------------------------------------------------------------------
 *  Vérifie que TOUTE pièce jointe est détectée quel que soit son format (PDF, image
 *  JPG/PNG/WEBP/HEIC/TIFF, Office, ZIP), que le tri tient compte des pièces (une image
 *  de facture → facture, pas « RDV garage »), et que les formats non lisibles auto sont
 *  signalés sans être silencieusement ignorés. Source UNIQUE : _shared/triage.mjs.
 *  Couvre les scénarios imposés (volet 8). Pur, sans réseau. node tests/unit/gmail-pieces.mjs
 * ========================================================================== */
import { T } from '../../supabase/functions/_shared/triage.mjs';

let ok = 0, ko = 0;
const check = (label, cond, got) => {
  if (cond) { ok++; } else { ko++; console.log('❌', label, got !== undefined ? '\n   obtenu: ' + JSON.stringify(got) : ''); }
};

// Société fictive : expéditeur interne connu (comme shakil.nubee@…), un véhicule.
const ctx = { vehicules: [{ immat: 'ZP-192-HV' }], amendes: [{ numeroAvis: '2610000000001' }], sinistres: [{ key: 'sin-01', plaque: 'ZP-192-HV' }], knownSenders: ['interne@societe.fr'] };
const img = (fn, id, extra) => Object.assign({ filename: fn, attachmentId: id || ('ATT-' + fn), size: 900000, mimeType: 'image/jpeg', kind: 'image', analysable: true }, extra || {});
const pdf = (fn, id) => ({ filename: fn, attachmentId: id || ('ATT-' + fn), size: 500000, mimeType: 'application/pdf', kind: 'pdf', analysable: true });
const base = (over) => Object.assign({ id: 'm', from: 'Interne <interne@societe.fr>', fromEmail: 'interne@societe.fr', subject: '', snippet: '', bodyText: '', labels: ['INBOX'], pdfs: [], hasPdf: false }, over || {});

// ── 1) pieceKind / pieceAnalysable : chaque format ──────────────────────────
check('kind PDF', T.pieceKind('application/pdf', 'f.pdf') === 'pdf');
check('kind JPG', T.pieceKind('image/jpeg', 'f.jpg') === 'image');
check('kind JPEG (ext seule)', T.pieceKind('', 'photo.jpeg') === 'image');
check('kind PNG', T.pieceKind('image/png', 'f.png') === 'image');
check('kind WEBP', T.pieceKind('image/webp', 'f.webp') === 'image');
check('kind HEIC', T.pieceKind('image/heic', 'f.heic') === 'image');
check('kind TIFF', T.pieceKind('image/tiff', 'f.tiff') === 'image');
check('kind Word', T.pieceKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'f.docx') === 'office');
check('kind Excel (ext)', T.pieceKind('', 'f.xlsx') === 'office');
check('kind ZIP', T.pieceKind('application/zip', 'f.zip') === 'archive');
check('analysable PDF = oui', T.pieceAnalysable('pdf') === true);
check('analysable JPG = oui', T.pieceAnalysable('image', 'image/jpeg', 'f.jpg') === true);
check('analysable HEIC = non', T.pieceAnalysable('image', 'image/heic', 'f.heic') === false);
check('analysable TIFF = non', T.pieceAnalysable('image', 'image/tiff', 'f.tiff') === false);
check('analysable Office = non', T.pieceAnalysable('office') === false);
check('analysable ZIP = non', T.pieceAnalysable('archive') === false);

// ── 2) collectPieces : récursif, tous formats, exclut le logo inline minuscule ──
const payload = { parts: [
  { filename: 'facture.pdf', mimeType: 'application/pdf', body: { attachmentId: 'P1', size: 400000 } },
  { mimeType: 'multipart/related', parts: [
    { filename: 'photo1.jpg', mimeType: 'image/jpeg', body: { attachmentId: 'P2', size: 900000 } },
    { filename: 'logo.png', mimeType: 'image/png', headers: [{ name: 'Content-Disposition', value: 'inline' }], body: { attachmentId: 'L', size: 3000 } },
  ] },
  { filename: 'bordereau.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: { attachmentId: 'P3', size: 20000 } },
  { mimeType: 'text/html', body: { data: 'xxx' } }, // corps : pas d'attachmentId → ignoré
] };
const pieces = T.collectPieces(payload);
check('collectPieces compte 3 (pdf+jpg+xlsx, pas le logo 3Ko ni le corps)', pieces.length === 3, pieces.map(p => p.filename));
check('collectPieces garde l image', pieces.some(p => p.filename === 'photo1.jpg' && p.kind === 'image' && p.analysable === true));
check('collectPieces garde le PDF', pieces.some(p => p.filename === 'facture.pdf' && p.kind === 'pdf'));
check('collectPieces marque xlsx non analysable', pieces.some(p => p.filename === 'bordereau.xlsx' && p.kind === 'office' && p.analysable === false));
check('collectPieces exclut le petit logo inline', !pieces.some(p => p.filename === 'logo.png'));
// Une GROSSE image inline (vraie facture intégrée au corps) n'est PAS exclue.
const grosInline = T.collectPieces({ parts: [{ filename: 'facture-scan.jpg', mimeType: 'image/jpeg', headers: [{ name: 'Content-Disposition', value: 'inline' }], body: { attachmentId: 'G', size: 400000 } }] });
check('collectPieces garde une grosse image inline (vraie facture)', grosInline.length === 1 && grosInline[0].kind === 'image');

// ── 3) Scénarios de classification (volet 8) ────────────────────────────────
// (a) Mail d'IMAGES uniquement — le cas réel « FACTURES REVISIONS » (2 JPG)
const a = T.classify(base({ subject: 'FACTURES REVISIONS', pdfs: [img('clerici_auto-0.jpg'), img('clerici_auto-1.jpg')], hasPdf: true }), ctx);
check('(a) mail 2 images « FACTURES REVISIONS » → facture (pas RDV garage)', a.domaine === 'facture', a.domaine + '/' + a.action);
check('(a) les 2 pièces image sont lisibles', (a.pieces || []).filter(p => p.analysable).length === 2);
// Régression d'origine : SANS les images (bug), le même mail tombait en « RDV garage ».
const aBug = T.classify(base({ subject: 'FACTURES REVISIONS', pdfs: [], hasPdf: false }), ctx);
check('(a-bug) sans pièces, retombe en maintenance (prouve la cause racine)', aBug.domaine === 'maintenance');

// (b) Mail de PDF uniquement — facture garage classique
const b = T.classify(base({ subject: 'Votre facture révision ZP-192-HV', pdfs: [pdf('facture_123.pdf')], hasPdf: true }), ctx);
check('(b) mail PDF facture → facture', b.domaine === 'facture', b.domaine);

// (c) Mail MIXTE PDF + image → facture, chaque pièce avec son kind
const c = T.classify(base({ subject: 'Facture + photo révision', pdfs: [pdf('facture.pdf'), img('photo.jpg')], hasPdf: true }), ctx);
check('(c) mixte PDF+image → facture', c.domaine === 'facture', c.domaine);
check('(c) kinds portés par les pièces', c.pieces.some(p => p.kind === 'pdf') && c.pieces.some(p => p.kind === 'image'));

// (d) Plusieurs factures dans un même mail (2 PDF « facture » de révision — lien flotte via « révision »)
const d = T.classify(base({ subject: 'Factures révision', pdfs: [pdf('facture_A.pdf'), pdf('facture_B.pdf')], hasPdf: true }), ctx);
check('(d) plusieurs factures → facture', d.domaine === 'facture', d.domaine);
check('(d) 2 pièces lisibles', d.pieces.length === 2);

// (e) Facture photographiée (image) avec plaque reconnue dans le nom → véhicule proposé
const e = T.classify(base({ subject: 'facture', bodyText: 'révision ZP-192-HV', pdfs: [img('IMG_2201.jpg')], hasPdf: true }), ctx);
check('(e) facture image + plaque connue → facture, véhicule proposé', e.domaine === 'facture' && e.refs && e.refs.plaque);

// (f) Mail avec SIGNATURE + LOGO seulement (pas de vraie pièce) → aucune pièce, hors flotte générique
const f = T.classify(base({ subject: 'Bonjour', bodyText: 'Cordialement', pdfs: [], hasPdf: false }), ctx);
check('(f) signature/logo seuls → pas retenu comme pièce', (f.pieces || []).length === 0);

// (g) Document ILLISIBLE auto (Office/ZIP) joint à une facture → pièce présente mais non analysable
const g = T.classify(base({ subject: 'facture ZP-192-HV', pdfs: [{ filename: 'facture.docx', attachmentId: 'D1', size: 20000, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'office', analysable: false }], hasPdf: true }), ctx);
check('(g) pièce Office présente', (g.pieces || []).length === 1);
check('(g) pièce Office signalée non analysable', g.pieces[0].analysable === false);

// (h) Avis d'amende en image (photo de l'avis) + n° d'avis connu → domaine amende
const h = T.classify(base({ subject: 'avis de contravention', bodyText: 'avis 2610000000001', pdfs: [img('avis_antai.jpg')], hasPdf: true }), ctx);
check('(h) avis amende en image + n° connu → amende', h.domaine === 'amende', h.domaine);

// (i) Pièce assureur en image → sinistre (plaque connue, dossier unique)
const i = T.classify(base({ subject: 'prise en charge sinistre ZP-192-HV', bodyText: 'prise en charge', pdfs: [img('expertise.jpg')], hasPdf: true }), ctx);
check('(i) pièce sinistre en image → sinistre', i.domaine === 'sinistre', i.domaine);

// (j) Import répété : même pièce classée deux fois → même domaine (déterministe, pas de divergence)
const j1 = T.classify(base({ subject: 'FACTURES REVISIONS', pdfs: [img('x.jpg', 'ATTX')], hasPdf: true }), ctx);
const j2 = T.classify(base({ subject: 'FACTURES REVISIONS', pdfs: [img('x.jpg', 'ATTX')], hasPdf: true }), ctx);
check('(j) classification déterministe (import répété identique)', j1.domaine === j2.domaine && j1.action === j2.action);

console.log(ko === 0 ? `\n✅ TOUS LES TESTS PASSENT (${ok} assertions)` : `\n❌ ${ko} échec(s) sur ${ok + ko}`);
process.exit(ko === 0 ? 0 : 1);

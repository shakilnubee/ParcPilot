/* ============================================================================
 * MODÈLE D'IMPORT (vierge) — générateur STANDALONE, sans app.js.
 * ----------------------------------------------------------------------------
 * Sert les pages JIS qui ne chargent PAS app.js (onboarding) pour qu'elles
 * téléchargent EXACTEMENT le même modèle Excel que « Outils → Importer en lot »
 * (mêmes en-têtes, même ordre, compatible avec l'import `FP.injectDataIO`).
 *
 * ⚠️ SOURCE UNIQUE DES EN-TÊTES : la liste ci-dessous (COLS) doit rester
 * identique aux colonnes d'import de `pages/vehicules.html` / `pages/conducteurs.html`.
 * Un garde `scripts/check-bugs.mjs` FAIT ÉCHOUER le déploiement si elles divergent
 * → impossible de livrer un modèle incompatible avec l'import.
 *
 * L'écrivain .xlsx est porté de `FP.buildXlsx` (app.js) : ZIP « store » + CRC32
 * écrits à la main, aucune dépendance, UTF-8 correct, en-tête figé + onglet
 * « Instructions » + menus déroulants (Carburant / Statut).
 * ========================================================================== */
(function () {
  'use strict';

  // En-têtes CANONIQUES (doivent = les `label` des colonnes d'import, dans l'ordre, hors `id`/lecture seule).
  var COLS = {
    // ⚠️ MODÈLE CLIENT SIMPLIFIÉ (onboarding « À remettre au client »). On NE demande PAS au client les
    // champs techniques CO2 / puissance fiscale / statut / catégorie (lus automatiquement sur la carte grise,
    // ou gérés dans PP). « Dernier CT » = date du DERNIER contrôle effectué (≠ échéance « Prochain CT », que PP
    // garde à part). L'import (FP.injectDataIO) reconnaît ces libellés ET les anciens (« Valeur d'achat »,
    // « Prochain CT », Catégorie/Statut/CO2/Puissance fiscale) → compatibilité ascendante totale.
    vehicules: [
      { key: 'immat', label: 'Immatriculation', oblig: true, hint: "Plaque d'immatriculation du véhicule", ex: 'ZZ-123-ZZ' },
      { key: 'marque', label: 'Marque', hint: 'Marque du véhicule', ex: 'Peugeot' },
      { key: 'modele', label: 'Modèle', hint: 'Modèle', ex: '308' },
      { key: 'groupes', label: 'Groupes', hint: 'Groupe(s) ; sépare par « | » si plusieurs', ex: 'Commerciaux' },
      { key: 'km', label: 'Km', hint: 'Kilométrage actuel — un nombre, sans « km »', ex: '45000' },
      { key: 'chauffeur', label: 'Chauffeur', hint: 'Conducteur attribué (qui conduit ce véhicule)', ex: 'Camille Martin' },
      { key: 'chauffeurEmail', label: 'Email conducteur', hint: "E-mail du conducteur (pour lui envoyer l'accès QR) — crée/complète sa fiche conducteur", ex: 'camille.martin@exemple.fr' },
      { key: 'dateDernierCT', label: 'Dernier CT', hint: 'Date du DERNIER contrôle technique effectué (JJ/MM/AAAA)', ex: '15/03/2025' },
      { key: 'dateMiseEnCirculation', label: 'Mise en circulation', hint: '1re mise en circulation (JJ/MM/AAAA)', ex: '12/06/2022' },
      { key: 'vin', label: 'VIN', hint: 'N° de série / VIN — carte grise, champ E', ex: 'VF3ABCDE1234567' },
      { key: 'carburant', label: 'Carburant', hint: "Type d'énergie — à choisir dans la liste", ex: 'Diesel', choices: ['Essence', 'Diesel', 'Électrique', 'Hybride', 'Hybride rechargeable', 'GPL', 'Hydrogène', 'Micro-hybride'] },
      { key: 'proprietaire', label: 'Propriétaire juridique', hint: 'Propriétaire ou loueur (leasing)', ex: 'Ma Société SAS' },
      { key: 'entiteRattachement', label: 'Entité de rattachement', hint: 'Entité / établissement de rattachement', ex: 'Siège' },
      { key: 'modeDetention', label: 'Mode de détention', hint: 'Achat, leasing (LLD/LOA), location…', ex: 'Leasing' },
      { key: 'paysImmat', label: "Pays d'immatriculation", hint: "Pays d'immatriculation du véhicule", ex: 'France' },
      { key: 'valeurAchat', label: "Prix d'achat", hint: "Prix d'achat TTC (€, sans centimes) — un nombre (ou le loyer si leasing)", ex: '28000' }
    ],
    conducteurs: [
      { key: 'name', label: 'Conducteur', hint: 'Nom affiché du conducteur (si tu n\'as pas Prénom/Nom séparés)', ex: 'Camille Martin' },
      { key: 'key', label: 'Clé', hint: 'Identifiant interne (laisser VIDE : généré automatiquement)', ex: '' },
      { key: 'nom', label: 'Nom', hint: 'Nom de famille', ex: 'Martin' },
      { key: 'prenom', label: 'Prénom', hint: 'Prénom (gère les prénoms composés)', ex: 'Camille' },
      { key: 'dateNaissance', label: 'Date de naissance', hint: 'JJ/MM/AAAA', ex: '04/09/1990' },
      { key: 'adresse', label: 'Adresse', hint: 'Adresse postale', ex: '12 rue des Lilas, 75011 Paris' },
      { key: 'tel', label: 'Téléphone', hint: 'Garde le 0 initial (format texte)', ex: '0612345678' },
      { key: 'email', label: 'Email', hint: 'E-mail professionnel (accès portail + relevés km)', ex: 'camille.martin@exemple.fr' },
      { key: 'note', label: 'Note', hint: 'Remarque libre (facultatif)', ex: '' }
    ]
  };

  var LABELS = {
    vehicules: COLS.vehicules.map(function (c) { return c.label; }),
    conducteurs: COLS.conducteurs.map(function (c) { return c.label; })
  };

  // ----- Écrivain .xlsx (porté de FP.buildXlsx — aucune dépendance) ------------------------------
  var CRC = (function () { var c, t = [], n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
  function buildXlsx(headers, sheetName, opts) {
    opts = opts || {};
    var te = new TextEncoder();
    function crc32(b) { var c = 0xFFFFFFFF, i; for (i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
    function enc(s) { return te.encode(s); }
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function colL(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - (m + 1)) / 26; } return s; }
    var HR = 1;
    var tintSet = {}; (opts.tintCols || []).forEach(function (c) { tintSet[c] = 1; });
    var rowsXml = ['<row r="1">' + headers.map(function (h, c) { return '<c r="' + colL(c) + '1" t="inlineStr" s="' + (tintSet[c] ? 3 : 2) + '"><is><t xml:space="preserve">' + esc(h) + '</t></is></c>'; }).join('') + '</row>'];
    var ncol = headers.length;
    var widths = [];
    for (var c = 0; c < ncol; c++) widths.push(Math.min(Math.max(String(headers[c] || '').length + 2, 12), 60));
    var colsXml = '<cols>' + widths.map(function (wd, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + wd + '" customWidth="1"/>'; }).join('') + '</cols>';
    var dvXml = '';
    var vals = (opts.validations || []).filter(function (v) { return v && v.col != null && v.values && v.values.length; });
    if (vals.length) {
      dvXml = '<dataValidations count="' + vals.length + '">' + vals.map(function (v) {
        var L = colL(v.col), lo = HR + 1, hi = HR + 1000;
        var list = esc('"' + v.values.map(function (x) { return String(x).replace(/,/g, ' '); }).join(',') + '"');
        return '<dataValidation type="list" allowBlank="1" showInputMessage="0" showErrorMessage="0" sqref="' + L + lo + ':' + L + hi + '"><formula1>' + list + '</formula1></dataValidation>';
      }).join('') + '</dataValidations>';
    }
    var viewsXml = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>';
    var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + viewsXml + colsXml + '<sheetData>' + rowsXml.join('') + '</sheetData>' + dvXml + '</worksheet>';
    // Onglet « Instructions »
    var s2rows = (opts.instr || []);
    var s2Xml = '', s2 = s2rows.length ? { name: 'Instructions', rows: s2rows } : null;
    if (s2) {
      var body = s2.rows.map(function (row, ri) { return '<row r="' + (ri + 1) + '">' + row.map(function (v, cc) { return '<c r="' + colL(cc) + (ri + 1) + '" t="inlineStr"' + (ri === 0 ? ' s="2"' : '') + '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>'; }).join('') + '</row>'; }).join('');
      var s2ncol = Math.max.apply(null, s2.rows.map(function (r) { return r ? r.length : 0; }).concat([0]));
      var w2 = []; for (var cc = 0; cc < s2ncol; cc++) { var w = 0; s2.rows.forEach(function (r) { var v = r && r[cc]; if (v != null && String(v).length > w) w = String(v).length; }); w2.push(Math.min(Math.max(w + 2, 12), 80)); }
      var s2cols = s2ncol ? '<cols>' + w2.map(function (wd, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + wd + '" customWidth="1"/>'; }).join('') + '</cols>' : '';
      s2Xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + s2cols + '<sheetData>' + body + '</sheetData></worksheet>';
    }
    var nm = String(sheetName || 'Modèle').slice(0, 31);
    var ctOverride = '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' + (s2 ? '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' : '');
    var wbSheets = '<sheet name="' + esc(nm) + '" sheetId="1" r:id="rId1"/>' + (s2 ? '<sheet name="Instructions" sheetId="2" r:id="rId3"/>' : '');
    var wbRels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + (s2 ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' : '');
    var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD1D1D6"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="1" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>';
    var files = [
      { name: '[Content_Types].xml', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + ctOverride + '</Types>') },
      { name: '_rels/.rels', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets + '</sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRels + '</Relationships>') },
      { name: 'xl/styles.xml', bytes: enc(stylesXml) },
      { name: 'xl/worksheets/sheet1.xml', bytes: enc(sheetXml) }
    ];
    if (s2) files.push({ name: 'xl/worksheets/sheet2.xml', bytes: enc(s2Xml) });
    var chunks = [], central = [], off = 0;
    function u16(n) { return [n & 255, (n >> 8) & 255]; }
    function u32(n) { return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]; }
    files.forEach(function (f) {
      var nameB = enc(f.name), crc = crc32(f.bytes), sz = f.bytes.length;
      var lh = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(sz), u32(sz), u16(nameB.length), u16(0));
      chunks.push(Uint8Array.from(lh), nameB, f.bytes);
      var ch = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(sz), u32(sz), u16(nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off));
      central.push(Uint8Array.from(ch), nameB);
      off += lh.length + nameB.length + sz;
    });
    var csize = 0; central.forEach(function (c) { csize += c.length; });
    var eocd = [].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(csize), u32(off), u16(0));
    var all = chunks.concat(central, [Uint8Array.from(eocd)]);
    var tot = 0; all.forEach(function (a) { tot += a.length; });
    var out = new Uint8Array(tot), p = 0; all.forEach(function (a) { out.set(a, p); p += a.length; });
    return out;
  }

  function download(type) {
    var defs = COLS[type]; if (!defs) return false;
    var headers = defs.map(function (c) { return c.label; });
    var tintCols = [], validations = [];
    defs.forEach(function (c, i) { if (c.choices && c.choices.length) { tintCols.push(i); validations.push({ col: i, values: c.choices }); } });
    var instr = [['Champ', 'Obligatoire', 'Description', 'Exemple']];
    defs.forEach(function (c) { instr.push([c.label, c.oblig ? 'Oui' : '', c.hint || '', c.ex || '']); });
    var sheetName = type === 'conducteurs' ? 'Conducteurs' : 'Véhicules';
    var bytes;
    try { bytes = buildXlsx(headers, sheetName, { tintCols: tintCols, validations: validations, instr: instr }); }
    catch (e) { return false; }
    var name = 'parc-pilot-modele-' + (type === 'conducteurs' ? 'conducteurs' : 'vehicules') + '.xlsx';
    try {
      var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} a.remove(); }, 150);
      return true;
    } catch (e) { return false; }
  }

  window.PPImportTemplate = { COLS: COLS, LABELS: LABELS, download: download };
})();

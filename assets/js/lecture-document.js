/* ============================================================
   PARC PILOT — LECTURE D'UN DOCUMENT PAR SON TEXTE (français, allemand, anglais, espagnol, italien)
   Règles pures, sans IA ni réseau : on lit ce qui est ÉCRIT, à côté du bon libellé. Rien d'écrit = rien de renvoyé.
   FP.lireTexte(pages, { nom, vehicules }) → { type, confiance, sections, langue, plaques, inconnue, vin, doute, avoir, champs }
     type       clé du référentiel FP.DOC_TYPES, ou '' si rien ne permet de conclure
     confiance  'eleve' (le titre du document le dit) | 'moyen' | 'faible' → en dessous de « eleve », c'est à vérifier
     sections   un même PDF peut réunir plusieurs documents : [{ type, pages:[1,2] }]
     plaques    immatriculations de la flotte de la société, lues dans le texte ; inconnue = plaque lue à côté de son libellé,
                mais absente de la flotte. Un numéro de fichier, de facture ou de contrat n'est JAMAIS pris pour une plaque.
   ============================================================ */
(function () {
  const FP = window.FP = window.FP || {};
  const plat = (s) => String(s == null ? '' : s).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`´]/g, "'").replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ');

  // ---- 1) Types : [clé, titres (le document se nomme ainsi), indices (termes propres à ce type)] — sans accents ----
  const TYPES = [
    ['constat', /constat amiable|declaration (?:d'accident|de sinistre)|europaischer unfallbericht|unfallbericht|schadenmeldung|schadenanzeige|accident (?:report|statement)|(?:notice|report) of loss|claim form|parte (?:europeo )?de accidente|declaracion (?:amistosa )?de (?:accidente|siniestro)|constatazione amichevole|denuncia di sinistro/, /circonstances de l'accident|unfallhergang|unfallgegner|vehicule b\b|third party|vehiculo b\b|veicolo b\b/],
    ['rapport-expertise', /rapport d'expertise|kfz-?gutachten|schadengutachten|sachverstandigengutachten|(?:engineer'?s?|damage|appraisal) report|informe (?:pericial|de peritacion)|perizia/, /expert automobile|sachverstandiger|perito\b/],
    ['prise-en-charge', /prise en charge|accord de reparation|reparaturfreigabe|kostenubernahme|repair authori[sz]ation|autorizacion de reparacion|autorizzazione (?:alla )?riparazione/, /numero de sinistre|n° (?:de )?sinistre|schadennummer|claim number|numero de siniestro|numero (?:di )?sinistro/],
    ['courrier-assureur', /offre d'indemnisation|indemnisation|schadenregulierung|settlement offer|oferta de indemnizacion|liquidazione (?:del )?sinistro/, /numero de sinistre|n° (?:de )?sinistre|schadennummer|claim number|numero de siniestro|numero (?:di )?sinistro/],
    ['attestation-assurance', /attestation d'assurance|carte (?:internationale|verte)|certificat international d'assurance|memo vehicule assure|internationale versicherungskarte|grune karte|versicherungs(?:bestatigung|nachweis)|international (?:motor )?insurance c(?:ard|ertificate)|green card|certificate of (?:motor )?insurance|carta verde|certificado (?:internacional )?de seguro|certificato (?:internazionale )?di assicurazione/, /piece justificative|deckungszusage|cover note|valable du .{4,30} au |gultig vom/],
    ['resiliation-assurance', /resiliation (?:de|du|d')|lettre de resiliation|kundigung|(?:policy|contract) cancellation|notice of cancellation|cancelacion de la poliza|anulacion de(?:l| la) (?:poliza|seguro)|disdetta/, /date d'effet de la resiliation|kundigungsfrist/],
    ['avenant-assurance', /avenant|nachtrag (?:zum|zur)|vertragsanderung|(?:policy )?endorsement|suplemento (?:a|de) la poliza|appendice di (?:polizza|variazione)/, /modifications? du contrat|anderung des versicherungsscheins/],
    ['facture-assurance', /beitragsrechnung|premium invoice|factura del seguro|fattura (?:di )?assicurazione|quittance (?:de|d') ?(?:prime|cotisation|assurance)|facture (?:d'|de l')assurance|recibo de (?:la )?prima|quietanza di premio/, /versicherungs?steuer|versicherungsteuer|taxe sur les (?:conventions|contrats) d'assurance|insurance premium tax|consorcio de compensacion|imposta sulle assicurazioni/],
    ['avis-echeance-prime', /avis d'echeance|appel (?:de|a) (?:cotisation|prime)|renewal notice|premium (?:due|notice)|aviso de vencimiento|avviso di scadenza|beitragsanpassung/, /echeance annuelle|prime annuelle|jahresbeitrag|annual premium|prima anual|premio annuo/],
    ['contrat-assurance', /contrat d'assurance|police d'assurance|conditions particulieres|versicherungsschein(?!-?(?:nummer|nr))|versicherungsvertrag(?!s?-?(?:nummer|nr))|insurance (?:policy|contract)|policy schedule|poliza de seguro|condiciones particulares|polizza (?:di )?assicura|contratto di assicurazione|condizioni particolari/, /numero de police|n° (?:de )?police|police n°|versicherungs(?:schein)?-?(?:nummer|nr)|versicherungsnehmer|policy (?:number|no)|policyholder|tomador del seguro|numero de poliza|numero (?:di )?polizza|contraente|franchise|selbstbeteiligung|vollkasko|teilkasko|haftpflicht/],
    ['contrat-leasing', /contrat de (?:location longue duree|location|leasing|credit-bail)|location longue duree|leasingvertrag|lease (?:agreement|contract)|leasing agreement|contrato de (?:renting|arrendamiento)|contratto di (?:leasing|noleggio)|noleggio a lungo termine/, /\blld\b|\bloa\b|loyer (?:mensuel|financier)|leasingrate|leasingnehmer|monthly rental|cuota mensual|canone mensile|kilometrage (?:contractuel|autorise)/],
    ['restitution-lld', /(?:pv|proces-verbal|rapport|bon) de restitution|ruckgabeprotokoll|vehicle return (?:form|report)|acta de devolucion|verbale di (?:restituzione|riconsegna)/, /frais de remise en etat/],
    ['etat-des-lieux', /etat des lieux|ubergabeprotokoll|vehicle (?:condition|handover) report|acta de entrega|verbale di consegna/, /niveau de carburant|kratzer|zustand des fahrzeugs/],
    ['carte-grise', /certificat d'immatriculation|carte grise|zulassungsbescheinigung|fahrzeugschein|fahrzeugbrief|(?:vehicle )?registration (?:certificate|document)|permiso de circulacion|carta di circolazione|documento unico di circolazione/, /date de premiere immatriculation|\bd\.?1\b.*\bd\.?2\b|erstzulassung|\bp\.?6\b/],
    ['controle-technique', /controle technique|proces-verbal de controle|hauptuntersuchung|\bhu-?bericht|prufbericht|\bmot test certificate|vehicle (?:safety )?inspection|inspeccion tecnica|informe itv|revisione periodica/, /defaillances|contre-visite|prochaine? (?:visite|controle)|nachste hauptuntersuchung|\btuv\b|\bdekra\b|resultado de la inspeccion/],
    ['code-cession', /certificat de cession|declaration de cession|code de cession|kaufvertrag|bill of sale|contrato de compraventa|atto di vendita/, /ancien proprietaire|nouveau proprietaire|kaufer|verkaufer/],
    ['avis-amende', /avis de contravention|amende forfaitaire|forfait (?:de )?post-?stationnement|bussgeldbescheid|verwarnungsgeld|zeugenfragebogen|penalty charge notice|(?:fixed )?penalty notice|parking charge|boletin de denuncia|denuncia de trafico|expediente sancionador|verbale di (?:contestazione|accertamento)|sanzione amministrativa/, /infraction|tatvorwurf|contravention|infraccion|infrazione|violazione/],
    ['permis', /permis de conduire|fuhrerschein|driving licen[cs]e|driver'?s? licen[cs]e|permiso de conducir|permiso de conduccion|patente di guida/, /categories? (?:du permis|b)\b/],
    ['carte-identite', /carte nationale d'identite|personalausweis|identity card|documento nacional de identidad|carta d'identita|\bpasse?port\b|reisepass|pasaporte|passaporto/, /nationalite|staatsangehorigkeit|nationality|nacionalidad|cittadinanza/],
    ['titre-sejour', /titre de sejour|carte de (?:sejour|resident)|aufenthaltstitel|residence permit|permiso de residencia|permesso di soggiorno/, /prefecture|auslanderbehorde/],
    ['devis-entretien', /\bdevis\b|kostenvoranschlag|\bangebot\b|\bquotation\b|\bestimate\b|presupuesto|preventivo/, /bon pour accord|unverbindlich|valable \d+ (?:jours|mois)/],
    ['ordre-reparation', /ordre de reparation|reparaturauftrag|werkstattauftrag|repair order|job card|orden de reparacion|ordine di (?:lavoro|riparazione)/, /travaux demandes|auszufuhrende arbeiten/],
    ['bon-commande', /bon de commande|bestellung|auftragsbestatigung|purchase order|order confirmation|pedido de compra|ordine d'acquisto/, /date de livraison|liefertermin/],
  ];
  const FACTURE = /\bfacture\b|\bavoir n[o°º]|\bcredit note\b|\bgutschrift\b|nota de (?:credito|abono)|nota di credito|\brechnung\b|\binvoice\b|\bfactura\b|\bfattura\b/, NUM_FACTURE = /facture n|avoir n|gutschrift(?:s)?-?(?:nummer|nr)|credit note (?:number|no)|n° (?:de )?facture|numero (?:de )?facture|rechnungs-?(?:nummer|nr)|invoice (?:number|no|#)|(?:numero|n[oº°]\.?) (?:de )?factura|numero (?:di )?fattura|fattura n/;
  const REGLES_FACTURE = [   // nature d'une facture, dans l'ordre : la première qui correspond l'emporte
    ['facture-assurance', /assurance (?:automobile|auto|flotte)|kfz-?versicherung|versicherungs(?:beitrag|schein)|insurance premium|seguro (?:de )?automovil|assicurazione auto|versicherung(?:s)?steuer/],
    ['facture-carburant', /\b(?:gazole|diesel|sp ?95|sp ?98|super e10|adblue|carburant|kraftstoff|fuel card|combustible|carburante)\b|peage|telepeage|maut|toll (?:charges?|road)|peaje|pedaggio/],
    ['facture-loyer', /loyer|leasingrate|monthly rental|cuota de renting|canone/],
    ['facture-entretien', /revision|vidange|main d'oeuvre|pneu|plaquettes|freins?|carrosserie|pare-brise|inspektion|olwechsel|arbeitslohn|reifen|bremse|labou?r\b|oil change|tyre|tire\b|brake|bodywork|mano de obra|aceite|neumatico|manodopera|tagliando|pneumatici|cambio olio/],
  ];

  // Type d'une page ou d'un document : un TITRE vaut 5 (8 s'il est en tête de page), un terme propre au type vaut 2.
  function noter(texte) {
    const t = plat(texte), tete = t.slice(0, 420), notes = [];
    for (const [cle, titre, indice] of TYPES) {
      let n = titre.test(tete) ? 8 : titre.test(t) ? 5 : 0; if (indice.test(t)) n += 2;
      if (n) notes.push([cle, n]);
    }
    if (FACTURE.test(t) && (NUM_FACTURE.test(t) || FACTURE.test(tete))) {   // une facture se reconnaît à son titre ET à son numéro ; sa nature vient de ce qui est facturé
      const r = REGLES_FACTURE.find(([, re]) => re.test(t)), deja = notes.find(([c]) => c === 'facture-assurance');
      notes.push([r ? r[0] : 'facture', (FACTURE.test(tete) ? 8 : 5) + (NUM_FACTURE.test(t) ? 2 : 0) + (r ? 1 : 0) + (deja ? deja[1] : 0)]);
    }
    return notes.sort((a, b) => b[1] - a[1]);
  }

  // ---- 2) Langue : mots-outils et mots de document propres à chaque langue ----
  const LANGUES = {
    fr: /\b(?:le|la|les|des|du|une|est|pour|avec|votre|vous|nous|et|assurance|immatriculation|facture|vehicule|montant|contrat)\b/g,
    de: /\b(?:der|die|das|und|den|dem|fur|mit|ist|ihr|ihre|wir|nicht|vom|zum|versicherung\w*|\w*kennzeichen|fahrzeug\w*|\w*rechnung\w*|\w*betrag)\b/g,
    en: /\b(?:the|and|of|for|your|with|you|this|from|is|insurance|policy|vehicle|invoice|registration|amount)\b/g,
    es: /\b(?:el|los|las|del|para|con|por|su|usted|y|seguro|poliza|matricula|fecha|factura|vehiculo|importe)\b/g,
    it: /\b(?:il|gli|della|delle|del|per|con|che|di|vostro|assicurazione|polizza|targa|fattura|veicolo|veicoli|importo)\b/g,
  };
  function langue(t) { let m = '', n = 1; for (const [l, re] of Object.entries(LANGUES)) { const c = (t.match(re) || []).length; if (c > n) { n = c; m = l; } } return m; }

  // ---- 3) Plaques : celles de la flotte, écrites en toutes lettres (jamais un morceau d'un autre numéro) ----
  const norm = (s) => String(s == null ? '' : s).toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, '');
  FP.plaqueDansTexte = (texte, plaque) => {
    const p = norm(plaque), fr = /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(p), corps = p.split('').join('[\\s.·/\\u2010-\\u2015\\u2212-]{0,3}');
    return p.length >= 5 && new RegExp(fr ? '(?<!\\d)' + corps + '(?![A-Z0-9])' : '(?<![A-Z0-9])' + corps + '(?![A-Z0-9])', 'i').test(String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  };
  const LIBELLE_PLAQUE = /(?:n° ?d'immatriculation|immatriculation|immatricule|amtl\.? ?kennzeichen|amtliches kennzeichen|kennzeichen|registration (?:number|mark|no\.?)|(?:number|licen[cs]e) plate|vehicle reg\.?|matricula|targa(?: del veicolo)?)\s*[:.]?\s*([a-z0-9]{1,4}[ -]?[a-z0-9]{1,4}(?:[ -]?[a-z0-9]{1,4})?)/g;
  function plaqueInconnue(t, connues) {
    for (const m of t.matchAll(LIBELLE_PLAQUE)) {
      for (const essai of [m[1], m[1].split(' ').slice(0, 2).join(' '), m[1].split(' ')[0]]) {
        const n = norm(essai); if (n.length < 5 || n.length > 9 || !/\d/.test(n) || !/[A-Z]/.test(n) || /^\d+[A-Z]?$/.test(n)) continue;
        if (!connues.some((c) => norm(c) === n)) return essai.toUpperCase().trim();
      }
    }
    return '';
  }

  // ---- 4) Montants et dates, à côté de leur libellé ----
  // « 1 428,00 », « 1.428,00 » et « 1,428.00 » disent la même chose : le DERNIER séparateur est celui des centimes.
  FP.montantLu = (s) => {
    const m = String(s == null ? '' : s).replace(/[\s  ']/g, '').match(/-?\d[\d.,]*/); if (!m) return null;
    let x = m[0].replace(/[.,]$/, ''); const v = x.lastIndexOf(','), p = x.lastIndexOf('.'), dec = Math.max(v, p);
    if (dec >= 0 && x.length - dec - 1 === 2) x = x.slice(0, dec).replace(/[.,]/g, '') + '.' + x.slice(dec + 1); else if (dec >= 0 && x.length - dec - 1 === 3 && !/^-?0[.,]/.test(x)) x = x.replace(/[.,]/g, ''); else x = x.replace(',', '.');
    const n = parseFloat(x); return isFinite(n) ? n : null;
  };
  const NB = "(-?\\d{1,3}(?:[ .,'\\u00a0\\u202f]\\d{3})*[.,]\\d{2}|-?\\d+[.,]\\d{2})(?!\\d)";
  const TVA = "(?:montant (?:de la )?)?t\\.?v\\.?a\\.?(?! ?(?:intra|n°|fr))|taxes? (?:sur les (?:conventions|contrats) d'assurance)?|mwst\\.?|mehrwertsteuer|versicherungs?steuer|vat(?! (?:no|number|reg))|insurance premium tax|\\bipt\\b|i\\.?v\\.?a\\.?(?! ?(?:n|es))|imposte?", TVA_NON = /intracom|ust-?id|vat (?:no|number|reg)/;
  const ENTRE = "[^\\d\\n]{0,45}?(?:\\(?\\d{1,2}(?:[.,]\\d{1,2})? ?%\\)?[^\\d\\n]{0,25})?";
  // Montants écrits après un libellé, dans l'ordre du document (le dernier de chaque ligne).
  const tous = (libelles, exclus) => { const re = new RegExp('(?:' + libelles + ')' + ENTRE + NB, 'g'); return (lignes) => lignes.filter((l) => !(exclus && exclus.test(l))).map((l) => [...l.matchAll(re)].pop()).filter(Boolean).map((m) => FP.montantLu(m[1])).filter((n) => n != null); };
  const pres = (libelles, exclus) => { const f = tous(libelles, exclus); return (lignes) => { const v = f(lignes)[0]; return v == null ? null : v; }; };
  // « Total » tout seul ne vaut qu'à défaut de « Total TTC », et jamais pour un total partiel (TVA, pièces, main d'œuvre, remise…).
  const PARTIEL = /\bht\b|h\.t|hors taxe|netto|excl|sous-?total|zwischensumme|subtotal|t\.?v\.?a\b|taxe|\btax\b|\bvat\b|mwst|mehrwert|steuer|\biva\b|pieces|main d'oeuvre|fourniture|remise|acompte|port\b|deplacement|forfait|rabais|rabatt|discount|labou?r|parts\b|arbeit|teile|mano de obra|manodopera|ricambi|piezas|heures|points?\b|regle|paye|\bpaid\b|payment|saving|economie|solde|verse|deposit|anzahlung|bezahlt|anticipo|acconto|pagad|pagat|litres?\b|\bkm\b/;
  // Une partie est déjà payée, ou un ancien solde s'ajoute : « net à payer » n'est plus le montant de la facture.
  const REGLE = /acompte|deja (?:regle|paye|verse)|(?:total|montant) (?:regle|paye|verse)|solde (?:precedent|anterieur|restant|du)|reste a payer|\bpaid\b|deposit|previous balance|balance due|anzahlung|bereits (?:be|ge)zahlt|restbetrag|anticipo|acconto|saldo/;
  const TTC_FACTURE = pres('total t\\.?t\\.?c\\.?|montant t\\.?t\\.?c\\.?|total toutes taxes(?: comprises)?|total (?:de la )?facture|brutto(?:betrag|summe)?|gesamtbetrag|rechnungsbetrag|endbetrag|grand total|invoice total|total incl[a-z.]* (?:vat|tax)|importe total|total factura|totale (?:fattura|documento)|prime (?:annuelle |totale )?ttc', /hors taxe|netto|excl/);
  const A_PAYER = pres('net a payer(?: ttc)?|total a payer|reste a payer|zu zahlen(?:der betrag)?|zahlbetrag|(?:total )?amount due|total due|balance due|total a pagar|totale da pagare', /hors taxe|netto|excl|precedent/);
  const MONTANTS = {
    montantTTC: [TTC_FACTURE, A_PAYER, (l) => { const v = tous('\\btotale?\\b', PARTIEL)(l); return v.length ? v[v.length - 1] : null; }],
    montantHT: [pres('total h\\.?t\\.?|montant h\\.?t\\.?|sous-?total h\\.?t|total hors taxes?|nettobetrag|netto(?:summe|betrag)?|zwischensumme|sub-?total|total excl[a-z.]* (?:vat|tax)|net amount|base imponible|imponibile')],
    montantTVA: [pres(TVA, TVA_NON)],
  };
  // Prime d'assurance : l'annuelle TTC, sinon rien. Un hors taxes, une garantie seule, une mensualité ou un trimestre ne sont pas la prime
  // annuelle : si le document ne parle que de ça, ou donne plusieurs montants, on ne tranche pas (`doute`).
  const PRIME = /\bprimes?\b|cotisation|beitrag|premium|\bprima\b|\bpremio\b/, AN = /annuel|\ban\b|totale?\b|jahres|jahrlich|annual|yearly|anual|annuo/, TTC = /ttc|t\.t\.c|inkl|incl|toutes taxes/;
  const PERIODE = /mensuel|\bmois\b|monat|month|mensual|mensile|\bmes\b|\bmese\b|trimestr|vierteljahr|quartal|quarter|semestr|halbjahr|half-?year|six-?month/, HORS_TAXE = /\bht\b|h\.t|hors taxe|nette?\b|netto|neta\b|netta\b|\bnet\b|zzgl|excl|plus (?:vat|tax|ipt)/;
  function primeLue(lignes) {
    const T = lignes.filter((l) => PRIME.test(l)), L = T.filter((l) => !PERIODE.test(l)), apresTTC = tous('ttc|t\\.t\\.c\\.?|inkl|incl|toutes taxes'), apresMot = tous(PRIME.source, HORS_TAXE), sansTaxe = lignes.some((l) => /zzgl|plus (?:vat|tax|ipt)/.test(l)) || T.some((l) => HORS_TAXE.test(l));
    for (const [v, sur] of [[apresTTC(L.filter((l) => AN.test(l))), 1], [apresTTC(L), 1], [apresMot(L.filter((l) => AN.test(l) && !TTC.test(l))), 0], [apresMot(L.filter((l) => !TTC.test(l))), 0]]) { const n = [...new Set(v)]; if (n.length === 1 && (sur || !sansTaxe)) return { v: n[0] }; if (n.length) return { doute: true }; }
    return T.some((l) => /\d[.,]\d{2}/.test(l)) ? { doute: true } : {};
  }
  const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, januar: 1, februar: 2, marz: 3, juni: 6, juli: 7, august: 8, oktober: 10, dezember: 12, january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, september: 9, october: 10, november: 11, december: 12, enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12, gennaio: 1, febbraio: 2, aprile: 4, maggio: 5, giugno: 6, luglio: 7, settembre: 9, ottobre: 10, dicembre: 12 };
  const DATE = "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{1,2}(?:er|\\.|st|nd|rd|th)? (?:de )?[a-z]{3,10}\\.?,? (?:de )?\\d{4}|[a-z]{3,9} \\d{1,2},? \\d{4})";
  FP.dateLue = (s) => {
    const t = plat(s).trim(); let a, m, j, r = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (r) [, a, m, j] = r; else if ((r = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/))) [, j, m, a] = r;
    else if ((r = t.match(/^(\d{1,2})(?:er|\.|st|nd|rd|th)? (?:de )?([a-z]+)\.?,? (?:de )?(\d{4})/))) { j = r[1]; m = MOIS[r[2]]; a = r[3]; } else if ((r = t.match(/^([a-z]+) (\d{1,2}),? (\d{4})/))) { m = MOIS[r[1]]; j = r[2]; a = r[3]; } else return '';
    a = +a < 100 ? 2000 + +a : +a; m = +m; j = +j; const d = new Date(Date.UTC(a, m - 1, j));
    return m && d.getUTCMonth() === m - 1 && d.getUTCDate() === j && a > 1950 && a < 2100 ? d.toISOString().slice(0, 10) : '';
  };
  const date = (libelles) => (lignes) => { const re = new RegExp('(?:' + libelles + ')[^\\d\\n]{0,30}?' + DATE); for (const l of lignes) { const m = l.match(re), d = m && FP.dateLue(m[1]); if (d) return d; } return ''; };
  const DATES = {
    // Le libellé précis, où qu'il soit ; « date » tout court seulement à défaut, et jamais celle du véhicule, d'une échéance ou d'une livraison.
    date: (l) => date("date (?:de (?:la |l')?(?:facture|avoir)|d'emission|de facturation|d'edition)|(?:facture|avoir) du|rechnungsdatum|ausstellungsdatum|belegdatum|invoice date|credit note date|date of issue|fecha (?:de (?:la )?factura|de emision)|data (?:fattura|di emissione|documento)")(l)
      || date("\\bdatum\\b|\\bdate\\b|\\bfecha\\b|\\bdata\\b")(l.filter((x) => !/circulation|immatricul|echeance|\bdue\b|livraison|deliver|erstzulassung|zulassung|naissance|birth|geburt|limite|validite|expir|vencimiento|scadenza|fallig|matricul|effet|commande|\border\b|paiement|payment|reglement/.test(x))),
    dateDebut: date("valable (?:du|a partir du)|a compter du|date d'effet|prise d'effet|gultig (?:ab|vom)|versicherungsbeginn|beginn|valid from|effective (?:date|from)|start date|valido (?:desde|dal)|fecha de efecto|decorrenza"),
    dateFin: date("jusqu'?au|date d'echeance|echeance|expire le|gultig bis|ablauf(?:datum)?|versicherungsende|valid (?:until|to)|expir(?:y|ation) date|expires|end date|valido hasta|valida fino al|vencimiento|scadenza"),
  };
  // Un numéro peut être écrit par groupes (« 777 10 000001 »), mais la date qui le suit sur la ligne n'en fait pas partie.
  const REFERENCE = "([a-z]{0,4}[ -]?(?:\\d{1,6}(?: \\d{2,9}(?![./-]?\\d*[./-]))+|\\d[a-z0-9./-]{3,24}))";
  const ref = (libelles) => (lignes) => { const re = new RegExp('(?:' + libelles + ")\\s*(?:n[o°º]?\\.?)?\\s*[:.#]?\\s*" + REFERENCE); for (const l of lignes) { const m = l.match(re); if (m) return m[1].toUpperCase().replace(/[.\-/]+$/, '').trim(); } return ''; };
  // AVOIR (argent rendu) : le document se nomme ainsi en tête. Ses montants se comptent en moins, et son numéro n'est pas celui de la facture annulée.
  const avoirDe = (lignes) => lignes.slice(0, 14).some((l) => /^\W*(?:facture d')?avoir\b(?! (?:pris|ete|lu|recu|un|une|le|la|les)\b)|\bavoir n[o°º]|^\W*(?:credit note|gutschrift|rechnungskorrektur|nota de (?:credito|abono)|nota di credito|note de credit)\b/.test(l));
  const REFS = {
    numero: (l) => avoirDe(l) ? ref("(?:facture d')?avoir n[o°º]?|n° (?:d'|de l')?avoir|numero (?:d'|de l')?avoir|credit note (?:number|no\\.?|#)|gutschrift(?:s)?-?(?:nummer|nr)\\.?|(?:nota|numero) de (?:credito|abono) n[oº°.]?|nota di credito n[.°]?|avoir|gutschrift|credit note")(l) : ref("facture n[o°º]?|n° (?:de )?facture|numero (?:de )?facture|rechnungs-?(?:nummer|nr)\\.?|invoice (?:number|no\\.?|#)|(?:numero|n[oº°]\\.?) (?:de )?factura|factura n[oº°]?|numero (?:di )?fattura|fattura n[.°]?")(l),
    numeroPolice: ref("n° (?:de )?(?:police|contrat)|numero (?:de )?(?:police|contrat)|police n[o°º]?|contrat n[o°º]?|versicherungs(?:schein)?-?(?:nummer|nr)\\.?|vertragsnummer|policy (?:number|no\\.?)|numero de (?:la )?poliza|poliza n[oº°]?|numero (?:di )?polizza|polizza n[.°]?"),
    numeroSinistre: ref("n° (?:de |du )?(?:sinistre|dossier)|numero (?:de |du )?(?:sinistre|dossier)|schaden-?(?:nummer|nr)\\.?|claim (?:number|no\\.?|ref\\.?)|numero de siniestro|numero (?:di )?sinistro"),
  };

  FP.lireTexte = function (pages, opts) {
    opts = opts || {}; const P = (Array.isArray(pages) ? pages : [pages]).map((p) => String(p || '')), tout = P.join('\n'), t = plat(tout), lignes = tout.split('\n').map(plat).filter(Boolean);
    const vide = { type: '', confiance: 'faible', sections: [], langue: '', plaques: [], inconnue: '', vin: '', champs: {} };
    if (t.replace(/\s/g, '').length < 40) return vide;                                  // pas de couche texte (photo, scan) : rien à lire ici
    const notes = noter(tout), [type, note] = notes[0] || ['', 0], second = (notes[1] || ['', 0])[1];
    // Plusieurs documents dans le même fichier : une page qui porte SON titre ouvre une nouvelle partie.
    const sections = []; P.forEach((p, i) => { const n = noter(p)[0], cle = n && n[1] >= 8 ? n[0] : ''; const d = sections[sections.length - 1]; if (cle && (!d || d.type !== cle)) sections.push({ type: cle, pages: [i + 1] }); else if (d) d.pages.push(i + 1); });
    const principal = sections.length ? sections[0].type : (note >= 5 ? type : '');
    const vehs = opts.vehicules || [], plaques = vehs.map((v) => v && v.immat).filter((im, i, a) => im && a.indexOf(im) === i && FP.plaqueDansTexte(tout, im));
    const mv = tout.toUpperCase().match(/(?<![A-Z0-9])(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9])/), champs = {};
    for (const [k, f] of Object.entries(MONTANTS)) for (const lire of f) { const v = lire(lignes); if (v != null) { champs[k] = v; break; } }
    for (const [k, f] of Object.entries(Object.assign({}, DATES, REFS))) { const v = f(lignes); if (v) champs[k] = v; }
    // HT + TVA = TTC, toujours. Une ligne de TVA peut porter la base ET la taxe (« TVA 20 % 500,00 100,00 ») : on prend le montant écrit
    // qui tombe juste. Rien ne tombe juste = `doute` : à vérifier, jamais corrigé au hasard.
    const { montantHT: ht, montantTTC: ttc } = champs, juste = (x) => Math.abs(ht + x - ttc) < .025, prime = primeLue(lignes); let doute = !!prime.doute; if (prime.v != null) champs.prime = prime.v;
    if (ht != null && ttc != null && champs.montantTVA != null && !juste(champs.montantTVA)) { const x = lignes.filter((l) => new RegExp(TVA).test(l) && !TVA_NON.test(l)).flatMap((l) => [...l.matchAll(new RegExp(NB, 'g'))].map((m) => FP.montantLu(m[1]))).find(juste); if (x != null) champs.montantTVA = x; else doute = true; }
    // Le TTC ne vient pas d'un « Total TTC » alors qu'un acompte, un règlement ou un solde est cité, ou qu'un « TTC » sans montant est écrit : pas sûr.
    if (ttc != null && TTC_FACTURE(lignes) == null && (REGLE.test(t) || /\bttc\b|t\.t\.c/.test(t))) doute = true;
    if (ttc === 0) { delete champs.montantTTC; doute = true; }
    if (ht != null && ttc != null && Math.abs(ht) > Math.abs(ttc)) { delete champs.montantHT; doute = true; }   // un HT au-dessus du TTC = mauvais libellé : on ne garde pas
    const avoir = avoirDe(lignes); if (avoir) ['montantHT', 'montantTVA', 'montantTTC'].forEach((k) => { if (champs[k] > 0) champs[k] = -champs[k]; });
    else if (lignes.some((l) => /(?:ttc|total|payer|betrag|due)[^\d]{0,20}(?:- \d|\d[\d ., ]*,\d{2} ?-(?!\d))/.test(l))) doute = true;   // « - 120,00 » : un tiret ou un signe moins ?
    const vin = mv ? mv[0] : ''; if (!plaques.length && vin) { const v = vehs.find((x) => x && norm(x.vin) === vin); if (v) plaques.push(v.immat); }
    return { type: principal, confiance: !principal ? 'faible' : (sections.length || note >= 8) && (sections.length > 1 || note - second >= 2) ? 'eleve' : 'moyen', sections, langue: langue(t), plaques, inconnue: plaques.length ? '' : plaqueInconnue(t, vehs.map((v) => v && v.immat)), vin, doute, avoir, champs };
  };
})();

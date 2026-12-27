/* ============================================================
   PARC PILOT — LECTURE D'UN DOCUMENT PAR SON TEXTE (français, allemand, anglais, espagnol, italien)
   Règles pures, sans IA ni réseau : on lit ce qui est ÉCRIT, à côté du bon libellé. Rien d'écrit = rien de renvoyé.
   FP.lireTexte(pages, { nom, vehicules }) → { type, confiance, sections, langue, plaques, inconnue, vin, doute, montantsSurs, avoir, champs }
     type       clé du référentiel FP.DOC_TYPES, ou '' si rien ne permet de conclure
     confiance  'eleve' (le titre du document le dit) | 'moyen' | 'faible' → en dessous de « eleve », c'est à vérifier
     sections   un même PDF peut réunir plusieurs documents : [{ type, pages:[1,2] }]
     plaques    immatriculations de la flotte de la société, lues dans le texte ; inconnue = plaque lue à côté de son libellé,
                mais absente de la flotte. Un numéro de fichier, de facture ou de contrat n'est JAMAIS pris pour une plaque.
     montantsEcrits  tous les montants du texte : l'IA ne peut pas en avancer un qui n'y est pas.
     plusGrandTotal  le plus grand total écrit (0 si un ancien solde l'explique).
     montantsSurs  HT + TVA = TTC, et aucun total plus grand n'est écrit. Sinon les montants sont à vérifier.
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
  const NB = "(?<![\\d.,])(-?\\d{1,3}(?:[ .,'\\u00a0\\u202f]\\d{3})*[.,]\\d{2}|-?\\d+[.,]\\d{2})(?!\\d)";
  const TVA = "(?:montant (?:de la )?)?t\\.?v\\.?a\\.?(?! ?(?:intra|n°|fr))|(?<!hors )taxes? (?:sur les (?:conventions|contrats) d'assurance)?|mwst\\.?|mehrwertsteuer|umsatzsteuer(?!-?id)|\\bust\\b\\.?(?!-?id)|versicherungs?steuer|vat(?! (?:no|number|reg))|insurance premium tax|\\bipt\\b|i\\.?v\\.?a\\.?(?! ?(?:n|es))|imposte?", TVA_NON = /intracom|tva incl|ust-?id|umsatzsteuer-?id|vat (?:no|number|reg)|(?:non soumis|hors champ|exoner|sans|hors|\bex|exc[a-z]*\.?|inc[a-z]*\.?|ohne|inkl\.?|sin|senza)[^\d]{0,12}(?:tva|vat|mwst|iva|ust)\b/;
  const ENTRE = "[^\\d\\n]{0,45}?(?:\\(?\\d{1,2}(?:[.,]\\d{1,2})? ?%\\)?[^\\d\\n]{0,25})?";
  // Montants écrits après un libellé, dans l'ordre du document (le dernier de chaque ligne).
  const tous = (libelles, exclus) => { const re = new RegExp('(?:' + libelles + ')' + ENTRE + NB, 'g'); return (lignes) => lignes.filter((l) => !(exclus && exclus.test(l))).map((l) => [...l.matchAll(re)].pop()).filter(Boolean).map((m) => FP.montantLu(m[1])).filter((n) => n != null); };
  // Une ligne prête à être lue : « T.T.C. », « (TTC) » et « € TTC » disent la même chose ; une date n'est pas un montant.
  const epurer = (l) => l.replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b(?![.,]?\d)/g, ' ').replace(/\bt\.? ?t\.? ?c\b\.?/g, 'ttc').replace(/\bh\.? ?t\b\.?/g, 'ht').replace(/[()€*]/g, ' ').replace(/\s+/g, ' ');
  // « Total » tout seul ne vaut jamais pour un total partiel (TVA, pièces, main d'œuvre, remise…).
  const PARTIEL = /\bht\b|hors taxe|netto|excl|ohne|\bsin\b|senza|sous-?total|zwischensumme|subtotal|t\.?v\.?a\b|taxe|\btax\b|\bvat\b|mwst|mehrwert|steuer|\biva\b|pieces|main d'oeuvre|fourniture|remise|acompte|port\b|deplacement|forfait|rabais|rabatt|discount|labou?r|parts\b|arbeit|teile|mano de obra|manodopera|ricambi|piezas|heures|points?\b|regle|paye|\bpaid\b|payment|saving|economie|solde|verse|deposit|anzahlung|bezahlt|anticipo|acconto|pagad|pagat|litres?\b|\bkm\b|a payer|to pay|\bdue\b/;
  // Montants qui ne sont pas ceux de CETTE facture : capital de la société, ancien solde, cumul, devis, prix avant remise, reste du contrat.
  const AILLEURS = /capital|cumul|(?:du|montant|total) (?:du )?devis|avant (?:remise|reduction)|solde (?:precedent|anterieur)|previous balance|plafond|chiffre d'affaires|encours|(?:restant|reste) du au contrat|deja factur|au titre du contrat|economie|saving/;
  const PAS_HT = '(?! ?(?:ht\\b|hors tax|netto|exkl|excl|ohne|sin |senza|tva\\b|de la tva|iva\\b))';
  const GENERAL = tous('total general(?: ttc)?' + PAS_HT + '|grand total(?: ttc)?' + PAS_HT), TTC = tous('(?:total|montant|net|prix|loyer|facture|regler) ttc|^\\W*ttc|total tva incl[a-z.]*|total toutes taxes(?: comprises)?|total (?:de la )?facture(?: ttc)?' + PAS_HT + '|brutto(?:betrag|summe)?|(?:gesamt|rechnungs|end)(?:betrag|summe)' + PAS_HT + '|invoice total' + PAS_HT + '|total incl[a-z.]* (?:vat|tax)|total inc[a-z.]* (?:vat|tax)|importe total' + PAS_HT + '|total factura' + PAS_HT + '|totale (?:fattura|documento)' + PAS_HT + '|prime (?:annuelle |totale )?ttc');
  const A_PAYER = tous('net a payer(?: ttc)?|total a payer(?: ttc)?|ttc a payer|amount payable|(?:total|montant|somme|net|reste|solde)(?: total)? (?:a (?:payer|regler)|dus?\\b|due\\b)|zu zahlen(?:der betrag)?|zahlbetrag|(?:total )?amount due|total due|balance due|total a pagar|totale da pagare', /hors taxe|netto|excl|precedent/), NU = tous('\\b(?:totale?|gesamt)\\b', PARTIEL);
  const HT = tous('total ht|montant (?:ht|hors taxes?)|sous-?total ht|total (?:de la )?facture ht|total general ht|total hors taxes?|nettobetrag|netto(?:summe|betrag)?|zwischensumme|gesamtbetrag (?:ohne|netto)|sub-?total|total ex[a-z.]* (?:vat|tax)|net amount|importe total sin|totale? senza|base imponible|imponibile'), TAXE = tous(TVA, TVA_NON), HT_AUTRE = tous("total [a-z' ]{2,30} ht|summe netto|sous-?total(?! ttc)|net total|total net(?! a)|total hors tva|(?:prix|loyer) ht|importe neto|\\bsuma\\b|^\\W*ht|^\\W*net(?! a| due)");   // « Total consommations HT » : ne sert qu'à prouver un TTC
  const proche = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) < .025, somme = (L) => L.reduce((n, x) => n + x, 0), distincts = (L) => [...new Set(L)], TAUX = [2.1, 4, 5, 5.5, 7, 8.5, 9, 10, 12, 19, 20, 21, 22];
  // Le TTC est PROUVÉ quand HT + TVA = TTC et qu'aucun total plus grand n'est écrit. Sinon la valeur la plus vraisemblable est proposée, avec un doute.
  function montants(brutes) {
    const L = brutes.map(epurer).filter((l) => !AILLEURS.test(l)), G = GENERAL(L), T = TTC(L), A = distincts(T), P = A_PAYER(L), nu = NU(L), max = (X) => X.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0);
    const nombres = (l) => [...l.matchAll(new RegExp(NB, 'g'))].map((m) => FP.montantLu(m[1])), H = HT(L), V = TAXE(L), taux = (h, v) => TAUX.some((x) => Math.abs(v / h * 100 - x) < .25);
    // Une ligne de TOTAL porte les trois à la suite (« Total 100,00 20,00 120,00 »), ou une ligne de chiffres seuls, à un taux de TVA qui
    // existe. Une ligne de détail (« Loyer 300,00 60,00 360,00 ») ne prouve jamais le total de la facture.
    const TOTAL = /\btotale?\b|gesamt|\bsumme|\bsuma\b|a (?:payer|regler)|^\W*net\b/, trios = L.flatMap((l) => { const n = nombres(l), tot = TOTAL.test(l); if (!tot && /[a-z]/.test(l.replace(/\b(?:eur|euros?)\b/g, ''))) return []; return n.map((h, k) => [h, n[k + 1], n[k + 2]]).filter(([h, v, t]) => t != null && h && v && Math.abs(h + v - t) < .025 && (tot ? v / h > 0 && v / h < .28 : taux(h, v))); });
    const Hs = distincts([...H, ...(H.length > 1 ? [somme(H)] : []), ...HT_AUTRE(L)]), Vs = distincts([...V, ...(V.length > 1 ? [somme(V)] : []), ...L.filter((l) => new RegExp(TVA).test(l) && !TVA_NON.test(l)).flatMap(nombres)]);
    const prouve = (t) => { const x = trios.find((y) => proche(y[2], t)); if (x) return x; for (const h of Hs) for (const v of Vs) if (h && Math.abs(h + v - t) < .025 && Math.abs(h) >= Math.abs(v)) return [h, v, t]; return null; };
    // Du plus vraisemblable au moins vraisemblable. La somme des sous-totaux compte quand elle est écrite comme montant à payer.
    const essais = distincts([...G.slice(-1), ...(T.length > 1 && P.some((x) => proche(x, somme(T))) ? [somme(T)] : []), max([...A, ...nu]), ...A, ...P, ...nu, ...trios.map((x) => x[2])].filter((n) => n));
    const bon = essais.filter(prouve).sort((a, b) => Math.abs(b) - Math.abs(a))[0], ttc = bon != null ? bon : essais.length ? essais[0] : null; let [ht, tva] = bon != null ? prouve(bon) : [H.length ? H[0] : null, V.length ? V[0] : null];
    // Un total plus grand est écrit quelque part (même sous un libellé inconnu) : ce qu'on tient n'est peut-être qu'un sous-total.
    const autres = [...G, ...A, ...nu, ...P, ...L.filter((l) => !/brut|\bkwh\b|litres?\b|\bkm\b|points?\b/.test(l) && /\btotale?\b|\bgesamt|a (?:payer|regler)|zu zahlen|amount due|a pagar|da pagare|\bimporte\b/.test(l)).flatMap(nombres)], plusGrand = ttc != null && autres.some((x) => Math.abs(x) > Math.abs(ttc) + .025);
    const sansTva = L.some((l) => /t\.?v\.?a\.? non applicable|293 ?b|kleinunternehmer|steuerfrei|vat exempt/.test(l));   // pas de TVA : le total suffit
    const cite = brutes.some((l) => /(?:solde|saldo) (?:precedent|anterieur|anterior)|ancien solde|previous balance/.test(l)), prouves = distincts([...A, ...trios.map((x) => x[2])].filter((n) => n && prouve(n)));
    // Plusieurs totaux prouvés, et aucun n'est leur somme ni un total général : des sous-totaux, sans le vrai total.
    const sousTotaux = prouves.length > 1 && !G.length && !P.some((x) => proche(x, ttc)) && !proche(somme(prouves.filter((x) => x !== ttc)), ttc), doute = ttc == null ? autres.some((x) => x === 0) : sousTotaux || (bon == null && !(sansTva && distincts(autres).length === 1)) || (plusGrand && !cite);
    if (ht != null && ttc != null && Math.abs(ht) > Math.abs(ttc)) ht = null;                                                   // un HT au-dessus du TTC = mauvais libellé : on ne garde pas
    return { ttc, ht, tva, doute, plusGrandTotal: cite ? 0 : Math.max(0, ...autres.map(Math.abs)) };
  }
  // Prime d'assurance : l'annuelle TTC, sinon rien. Un hors taxes, une garantie seule, une mensualité ou un trimestre ne sont pas la prime
  // annuelle : si le document ne parle que de ça, ou donne plusieurs montants, on ne tranche pas (`doute`).
  const PRIME = /\bprimes?\b|cotisation|beitrag|premium|\bprima\b|\bpremio\b/, AN = /annuel|\ban\b|totale?\b|jahres|jahrlich|annual|yearly|anual|annuo/, DIT_TTC = /ttc|inkl|einschl|incl|toutes taxes/;
  const PERIODE = /mensuel|\bmois\b|monat|month|mensual|mensile|\bmes\b|\bmese\b|trimestr|vierteljahr|quartal|quarter|semestr|halbjahr|half-?year|six-?month/, HORS_TAXE = /\bht\b|h\.t|hors taxe|nette?\b|netto|neta\b|netta\b|\bnet\b|zzgl|excl|ohne|\bsin\b|senza|plus (?:vat|tax|ipt)/;
  // Durée, en mois, des périodes « du … au … » écrites dans le document.
  const DUREE = (lignes) => lignes.flatMap((l) => [...l.matchAll(ENTRE_DATES)]).map((m) => (Date.parse(FP.dateLue(m[2])) - Date.parse(FP.dateLue(m[1]))) / 2629800000).filter((n) => n > 0);
  function primeLue(brutes) {
    const lignes = brutes.map((l) => epurer(l)), T = lignes.filter((l) => PRIME.test(l) && !/rappel|ecoulee?|precedent|vorjahr|last year|previous|ano anterior|anno scorso/.test(l)), L = T.filter((l) => !PERIODE.test(l)), D = DUREE(brutes), an = D.some((d) => d > 11.4 && d < 12.6), court = D.some((d) => d <= 11.4), apresTTC = tous('ttc|inkl|einschl|incl|toutes taxes'), apresMot = tous(PRIME.source, HORS_TAXE), suivi = (X) => apresMot(X.filter((l) => /\d[.,]\d{2}(?: ?(?:eur|euros))? ?ttc/.test(l))), sansTaxe = lignes.some((l) => /zzgl|plus (?:vat|tax|ipt)/.test(l)) || T.some((l) => HORS_TAXE.test(l));
    const parVehicule = L.filter((l) => AN.test(l) && !/totale?\b/.test(l) && /\b[a-z]{2}[ -]?\d{3}[ -]?[a-z]{2}\b/.test(l)).length > 1;
    for (const [v, sur, dit] of [[[...apresTTC(L.filter((l) => AN.test(l))), ...suivi(L.filter((l) => AN.test(l)))], 1, 1], [[...apresTTC(L), ...suivi(L)], 1, 0], [apresMot(L.filter((l) => AN.test(l) && !DIT_TTC.test(l))), 0, 1], [apresMot(L.filter((l) => !DIT_TTC.test(l))), 0, 0]]) { const n = [...new Set(v)]; if (n.length === 1 && (sur || !sansTaxe) && !parVehicule && (dit || (an && !court)) && !(sur && apresTTC(L).some((x) => x > n[0] + .025))) return { v: n[0] }; if (n.length) return { doute: true }; }
    return T.some((l) => /\d[.,]\d{2}/.test(l)) ? { doute: true } : {};
  }
  const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, januar: 1, februar: 2, marz: 3, juni: 6, juli: 7, august: 8, oktober: 10, dezember: 12, january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, september: 9, october: 10, november: 11, december: 12, enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12, gennaio: 1, febbraio: 2, aprile: 4, maggio: 5, giugno: 6, luglio: 7, settembre: 9, ottobre: 10, dicembre: 12,
    janv: 1, jan: 1, fevr: 2, fev: 2, feb: 2, mar: 3, avr: 4, apr: 4, abr: 4, jun: 6, juil: 7, jul: 7, aug: 8, ago: 8, sept: 9, sep: 9, oct: 10, okt: 10, ott: 10, nov: 11, dec: 12, dez: 12, dic: 12, ene: 1, gen: 1, mag: 5, giu: 6, lug: 7, set: 9 };
  const DATE = "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{1,2}(?:er|\\.|st|nd|rd|th)? (?:de )?[a-z]{3,10}\\.?,? (?:de )?\\d{4}|[a-z]{3,9} \\d{1,2},? \\d{4})";
  FP.dateLue = (s) => {
    const t = plat(s).trim(); let a, m, j, r = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (r) [, a, m, j] = r; else if ((r = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/))) [, j, m, a] = r;
    else if ((r = t.match(/^(\d{1,2})(?:er|\.|st|nd|rd|th)? (?:de )?([a-z]+)\.?,? (?:de )?(\d{4})/))) { j = r[1]; m = MOIS[r[2]]; a = r[3]; } else if ((r = t.match(/^([a-z]+) (\d{1,2}),? (\d{4})/))) { m = MOIS[r[1]]; j = r[2]; a = r[3]; } else return '';
    a = +a < 100 ? 2000 + +a : +a; m = +m; j = +j; const d = new Date(Date.UTC(a, m - 1, j));
    return m && d.getUTCMonth() === m - 1 && d.getUTCDate() === j && a > 1950 && a < 2100 ? d.toISOString().slice(0, 10) : '';
  };
  const ENTRE_DATES = new RegExp('(?:\\bdu|\\bvom|\\bfrom|\\bdal|\\bdesde(?: el)?|\\bde)\\s+' + DATE + '\\s*(?:au|a|bis(?: zum)?|to|until|al|hasta(?: el)?|-)\\s+' + DATE, 'g');
  const ENTRE_DATES_1 = new RegExp(ENTRE_DATES.source);
  const date = (libelles, suite) => (lignes) => { const re = new RegExp('(?:' + libelles + ')[^\\d\\n]{0,' + (suite == null ? 30 : suite) + '}?' + DATE, 'g'); for (const l of lignes) for (const m of l.matchAll(re)) { const d = FP.dateLue(m[1]); if (d) return d; } return ''; };
  // « FACTURE N° F-12 du 02/12/2026 » : la date est celle de la facture. Le numéro suit directement le mot (« N° OR 88214 du … » est la date de
  // l'ordre de réparation). Pas « du … au … » (une période), ni la facture citée par un avoir ou un acompte.
  const NOMMEE = new RegExp("(?:(facture|rechnung|fattura|factura|invoice)|avoir|gutschrift|credit note|nota (?:de|di) credito|^\\W*(?=n[o°º]))(?:(?:\\s+(?!commande|contrat|devis|bon\\b|or\\b|ordre)[a-z']+){0,3}(?=[\\s:.]*n[o°ºr]\\b|[\\s:.]*n[°º])|(?:\\s+(?:acquittee|definitive|de (?:location|loyer|reparation)))?)[\\s:.]*(?:(?:n[o°º]?|nr|no|number|num)\\b[\\s:.°º]*)?(?:(?=\\S*\\d)[a-z0-9./-]+\\s+){0,3}(?:du|en date du|vom|del|de|dated|le|[-|])\\s+" + DATE + '(?!\\s*(?:au|bis|al|to|-)\\b)', 'g');
  const CITEE = /\b(?:sur|annul|selon|rappel|origine|zur?|against|relati|rectific|concern|correspond|impaye|acompte|avoir|gutschrift|storno)[a-z']*\b[^\d]*$/, LIGNE_CITEE = /\d[.,]\d{2}(?![.,/\d-])|deduit|acompte/;
  const PAS_FACTURE = /(?:\bdue|delivery|order|expiry|start|end|birth|effective|payment|service|\bjob|\bor|\bbl|livraison|echeance|limite)\s*$/;
  const PURES = (lignes, debut) => { const re = new RegExp((debut ? '^\\W*' : '\\b') + '(?:date|datum|fecha|data)\\b(?: et heure| et lieu)?[\\s:.]{0,6}' + DATE, 'g'); for (const l of lignes) for (const m of l.matchAll(re)) { const d = FP.dateLue(m[1]); if (d && !PAS_FACTURE.test(l.slice(0, m.index))) return d; } return ''; };
  const seule = (lignes) => PURES(lignes.filter((l) => NUM_FACTURE.test(l) && !LIGNE_CITEE.test(l)), false) || PURES(lignes, true) || sousTitre(lignes) || PURES(lignes, false);
  // Une date toute seule sur sa ligne, juste sous le titre : celle du document.
  const sousTitre = (lignes) => { const i = lignes.findIndex((l) => TITRE_FACTURE.test(l) || TITRE_AVOIR.test(l)); for (const l of i < 0 ? [] : lignes.slice(i + 1, i + 4)) { const m = l.match(new RegExp('^\\W*(?:le |du )?' + DATE + '\\W*$')), d = m && FP.dateLue(m[1]); if (d) return d; } return ''; };
  const nommee = (lignes) => { const av = avoirDe(lignes); for (const l of lignes) for (const m of l.matchAll(NOMMEE)) { const d = FP.dateLue(m[2]); if (d && !(m[1] && (CITEE.test(l.slice(0, m.index)) || (av && !/avoir|rectific/.test(m[0])))) && (/^\W*$/.test(l.slice(0, m.index)) && m[1] || !LIGNE_CITEE.test(l.replace(new RegExp(DATE, 'g'), ' ')))) return d; } return ''; };
  // Dates en colonnes : « Date facture   Date échéance » puis, dessous, « 08/12/2026   07/01/2027 ».
  const colonnes = (lignes) => { for (let i = 0; i + 1 < lignes.length; i++) { const T = [...lignes[i].matchAll(/\b(?:date|datum|fecha|data)\b(?: (?:de |d'|la |di )*[a-z]+)?/g)].map((m) => m[0]), D = [...lignes[i + 1].matchAll(new RegExp(DATE, 'g'))].map((m) => FP.dateLue(m[1])); if (!T.length || T.length !== D.length || new RegExp(DATE).test(lignes[i])) continue; const k = T.findIndex((x) => /factur|fattura|emission|edition/.test(x)); if (k >= 0) return D[k]; if (T.length === 1 && /^date(?: (?:n|client|code|page|numero|facture))?$/.test(T[0])) return D[0]; } return ''; };
  const periode = (lignes) => { const l = lignes.find((x) => /valable|validite|gultig|valid|garanti|assur|effet|versicher|vigencia/.test(x) && x.match(ENTRE_DATES)), m = l && [...l.matchAll(ENTRE_DATES)][0]; return m ? [FP.dateLue(m[1]), FP.dateLue(m[2])] : ['', '']; };
  const DEBUT = date("valable (?:du|a partir du)|a compter du|date d'effet|prise d'effet|gultig (?:ab|vom)|versicherungsbeginn|beginn|valid from|effective (?:date|from)|start date|valido (?:desde|dal)|fecha de efecto|decorrenza"), FIN = date("jusqu'?au|date d'echeance|echeance|expire le|gultig bis|ablauf(?:datum)?|versicherungsende|valid (?:until|to)|expir(?:y|ation) date|expires|end date|valido hasta|valida fino al|vencimiento|scadenza");
  const DATES = {
    // Le libellé précis, puis la date du titre, puis « émise le », puis « date » tout court COLLÉE à sa date, puis « Ville, le … ».
    date: (l) => date("date (?:de (?:la |l')?(?:facture|avoir|facturation)|facture|facturation|d'emission|(?:d')?edition)|rechnungsdatum|ausstellungsdatum|belegdatum|invoice date|credit note date|date of issue|fecha (?:(?:de )?(?:la )?factura|de emision)|data (?:fattura|di emissione|documento)", 12)(l)
      || nommee(l) || date("(?:emise?|editee?|etablie?|facturee?) le|ausgestellt am|issued on|emitida el|emessa il", 4)(l) || seule(l) || colonnes(l) || date("^\\W*[a-z][a-z' -]{1,28},(?: le)?", 2)(l.slice(0, 14).filter((x) => new RegExp(DATE + '\\W*$').test(x))) || date("^\\W*(?:en date du|du|le)", 2)(l.slice(0, 14).filter((x) => !ENTRE_DATES_1.test(x) && new RegExp(DATE + '\\W*$').test(x))),
    dateDebut: (l) => DEBUT(l) || periode(l)[0],
    dateFin: (l) => periode(l)[1] || FIN(l),
  };
  // Un numéro peut être écrit par groupes (« 777 10 000001 »), mais la date qui le suit sur la ligne n'en fait pas partie.
  const REFERENCE = "([a-z]{1,4}\\d{0,2}-\\d{2,}[a-z0-9./-]*|[a-z]{0,4}[ -]?(?:\\d{1,6}(?: \\d{2,9}(?![./-]?\\d*[./-]))+|\\d[a-z0-9./-]{3,24}))";
  const COURTE = "([a-z]{0,4}[ -]?\\d{1,3})(?![\\d./-])(?! sur )";   // « FACTURE N° 512 » : seulement juste derrière « n° »
  const ref = (libelles, courte) => (lignes) => { for (const [suite, R] of [['\\s*(?:(?:n[o°º]|n(?=[. ])|nr|numero|number)(?![a-z-])\\.?)?\\s*[:.#]?\\s*', REFERENCE], ...(courte ? [['\\s*[:.#]?\\s*', COURTE]] : [])]) { const re = new RegExp('(?:' + (R === COURTE ? courte : libelles) + ')' + suite + R, 'g'); for (const l of lignes) for (const m of l.matchAll(re)) { const v = m[1].toUpperCase().replace(/[.\-/]+$/, '').trim(); if (!/^(?:DU|LE|DE|VOM|DEL) /.test(v) && !/^\d{1,2}[./-]\d{1,2}[./-](?:20)?\d{2}$/.test(v)) return v; } } return ''; };
  // AVOIR (argent rendu) : le document porte CE titre, et aucun titre « Facture » au-dessus. Une ligne qui cite un avoir (déduit, disponible,
  // avec un montant) ne compte pas. Les deux titres à la fois : on ne change pas le signe, on le signale (`deux`).
  const TITRE_AVOIR = /^\W*(?:facture d'avoir|avoir(?=\W*$|\W* ?(?:commercial|client|n\b|n[o°º]|sur|relatif|du|date|[a-z]{0,4}-?\d))|credit note|gutschrift|rechnungskorrektur|nota de (?:credito|abono)|nota di credito|note de credit)|\bavoir n[o°º]/, CITE = /\d[.,]\d{2}(?!\d)|dedu|disponible|fiscal|impute|bereits|berucksichtigt|already|applied|utilise|rembourse/, TITRE_FACTURE = /^\W*(?:tax )?(?:facture(?! d'(?:avoir|origine))|rechnung|invoice|factura|fattura)\b|(?<!sur |sur la |annule |d'origine )\bfacture n[o°º]/;
  const titres = (lignes) => { const T = lignes.slice(0, 14), f = T.findIndex((l) => TITRE_FACTURE.test(l)); let a = T.findIndex((l) => TITRE_AVOIR.test(l) && !CITE.test(l)); if (a < 0) a = T.findIndex((l) => l.endsWith(FIN_AVOIR)); return { avoir: a >= 0 && (f < 0 || a <= f), deux: (a >= 0 && f >= 0 && a > f) || T.some((l) => /rectificativ/.test(l)) }; }, avoirDe = (lignes) => titres(lignes).avoir;
  // « GARAGE DU LAC AVOIR » : le titre, en capitales, au bout de la ligne d'en-tête. Repéré avant que le texte ne passe en minuscules.
  const FIN_AVOIR = ' \u2039avoir\u203a', marquer = (l, i) => plat(l) + (i < 8 && l.length < 90 && /\S.*\s(?:(?:FACTURE D['’])?AVOIR|CREDIT NOTE|GUTSCHRIFT|NOTE DE CR[ÉE]DIT|NOTA DI CREDITO|NOTA DE (?:CR[ÉE]DITO|ABONO))\s*$/.test(l) && !/\b(?:POUR|SANS|DOIT|PEUT|VOUS)\b/.test(l) ? FIN_AVOIR : '');
  const TITRE = /^\W*(?:facture|avoir|rechnung|gutschrift|invoice|credit note|factura|fattura|nota d[ei])\b(?!.*\d[.,]\d{2}(?![.,/\d-]))/;
  // « Facture mensuelle n° ST-2610-7781 », « Facture atelier AT042815 », « Rechnung 2026-019 » : le premier mot du titre qui porte un chiffre.
  const duTitre = (lignes) => { for (const l of lignes.slice(0, 14)) { if (!TITRE.test(l)) continue; const m = l.match(/^\W*[a-z' ]*?(?:n[.°oº]*|nr\.?|no\.?)?\s*[:.]?\s*(?<![a-z0-9])((?=[a-z./-]*\d)[a-z0-9][a-z0-9./-]+)/), v = m && m[1].toUpperCase().replace(/[.\-/]+$/, ''); if (v && !/^\d{1,2}[./-]\d{1,2}[./-](?:20)?\d{2}$/.test(v) && !/\b(?:du|le|de) $/.test(l.slice(0, l.indexOf(m[1])))) return v; } return ''; };
  const REFS = {
    // Le numéro du document lui-même : jamais celui d'une facture citée par un acompte ou un avoir déduit. À défaut, « N° … » seul en début de ligne.
    numero: (l) => { const L = l.filter((x) => TITRE.test(x) || !/acompte|deduit|deduire|annul|rectifica la/.test(x)), seul = ref('^\\W*(?:n[o°º]|numero|nummer|number|nr\\.?)', '^\\W*n[o°º](?= ?:? ?[a-z]{1,4}-?\\d)')(L.slice(0, 14));
      return (avoirDe(l) ? ref("(?:facture d')?avoir n[o°º]?|n° (?:d'|de l')?avoir|numero (?:d'|de l')?avoir|credit note (?:number|no\\.?|#)|gutschrift(?:s)?-?(?:nummer|nr)\\.?|(?:nota|numero) de (?:credito|abono) n[oº°.]?|nota di credito n[.°]?|rectificativa n[oº°]?|avoir|gutschrift|credit note|note de credit", "avoir n[o°º]")(L)
        : ref("facture n[o°º]?|n° (?:de )?facture|numero (?:de )?facture|facture(?= ?:| [a-z]{1,4}-?\\d)|rechnungs-?(?:nummer|nr)\\.?|rechnung nr\\.?|invoice (?:number|no\\.?|#)|(?:numero|n[oº°]\\.?) (?:de )?factura|factura n[oº°]?|numero (?:di )?fattura|fattura n[.°]?", "facture n[o°º]|n° de facture|numero de facture|rechnung nr\\.?|factura n[oº°]|fattura n[.°]")(L)) || duTitre(L) || seul; },
    numeroPolice: ref("n° (?:de )?(?:police|contrat)|numero (?:de )?(?:police|contrat)|police n[o°º]?|contrat n[o°º]?|versicherungs(?:schein)?-?(?:nummer|nr)\\.?|vertragsnummer|policy (?:number|no\\.?)|numero de (?:la )?poliza|poliza n[oº°]?|numero (?:di )?polizza|polizza n[.°]?"),
    numeroSinistre: ref("n° (?:de |du )?(?:sinistre|dossier)|numero (?:de |du )?(?:sinistre|dossier)|schaden-?(?:nummer|nr)\\.?|claim (?:number|no\\.?|ref\\.?)|numero de siniestro|numero (?:di )?sinistro"),
  };

  FP.lireTexte = function (pages, opts) {
    opts = opts || {}; const P = (Array.isArray(pages) ? pages : [pages]).map((p) => String(p || '')), tout = P.join('\n'), t = plat(tout), lignes = tout.split('\n').filter((l) => l.trim()).map(marquer);
    const vide = { type: '', confiance: 'faible', sections: [], langue: '', plaques: [], inconnue: '', vin: '', montantsSurs: true, champs: {} };
    if (t.replace(/\s/g, '').length < 40) return vide;                                  // pas de couche texte (photo, scan) : rien à lire ici
    const notes = noter(tout), [type, note] = notes[0] || ['', 0], second = (notes[1] || ['', 0])[1];
    // Plusieurs documents dans le même fichier : une page qui porte SON titre ouvre une nouvelle partie.
    const sections = []; P.forEach((p, i) => { const n = noter(p)[0], cle = n && n[1] >= 8 ? n[0] : ''; const d = sections[sections.length - 1]; if (cle && (!d || d.type !== cle)) sections.push({ type: cle, pages: [i + 1] }); else if (d) d.pages.push(i + 1); });
    const principal = sections.length ? sections[0].type : (note >= 5 ? type : '');
    const vehs = opts.vehicules || [], plaques = vehs.map((v) => v && v.immat).filter((im, i, a) => im && a.indexOf(im) === i && FP.plaqueDansTexte(tout, im));
    const mv = tout.toUpperCase().match(/(?<![A-Z0-9])(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9])/), champs = {};
    const M = montants(lignes); [['montantTTC', M.ttc], ['montantHT', M.ht], ['montantTVA', M.tva]].forEach(([k, v]) => { if (v != null) champs[k] = v; });
    for (const [k, f] of Object.entries(Object.assign({}, DATES, REFS))) { const v = f(lignes); if (v) champs[k] = v; }
    const prime = primeLue(lignes), { avoir, deux } = titres(lignes); const contrat = /^(?:contrat|avenant|attestation|avis-echeance|resiliation)/.test(principal); let montantsSurs = !(M.doute || deux) && M.ttc != null; 
    // Un montant à payer plus grand est écrit : ce n'était que la prime d'une garantie. (Une valeur assurée ou un capital ne comptent pas.)
    if (contrat && prime.v != null && lignes.map(epurer).some((l) => /prime|cotisation|beitrag|premium|a payer|a regler|total ttc|montant ttc|zu zahlen|amount due/.test(l) && !/rappel|ecoule|precedent|capital|valeur|garanti|plafond|maximum/.test(l) && [...l.matchAll(new RegExp(NB, 'g'))].some((m) => FP.montantLu(m[1]) > prime.v + .025))) { prime.v = null; prime.doute = true; }
    if (prime.v != null) champs.prime = prime.v;
    if (avoir) ['montantHT', 'montantTVA', 'montantTTC'].forEach((k) => { if (champs[k] > 0) champs[k] = -champs[k]; });
    else if (lignes.some((l) => /(?:ttc|total|payer|betrag|due)[^\d]{0,20}(?:- \d|\d[\d ., ]*,\d{2} ?-(?!\d))/.test(l))) montantsSurs = false;   // « - 120,00 » : un tiret ou un signe moins ?
    const vin = mv ? mv[0] : ''; if (!plaques.length && vin) { const v = vehs.find((x) => x && norm(x.vin) === vin); if (v) plaques.push(v.immat); }
    return { type: principal, confiance: !principal ? 'faible' : (sections.length || note >= 8) && (sections.length > 1 || note - second >= 2) ? 'eleve' : 'moyen', sections, langue: langue(t), plaques, inconnue: plaques.length ? '' : plaqueInconnue(t, vehs.map((v) => v && v.immat)), vin, doute: contrat ? !!prime.doute : M.ttc == null ? M.doute || deux : !montantsSurs, montantsSurs, plusGrandTotal: M.plusGrandTotal, montantsEcrits: lignes.map(epurer).flatMap((l) => [...l.matchAll(new RegExp(NB, 'g'))].map((m) => FP.montantLu(m[1]))), avoir, champs };
  };
})();

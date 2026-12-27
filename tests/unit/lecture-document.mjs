// Lecture d'un document par son TEXTE (assets/js/lecture-document.js) — textes entièrement inventés, plaques « Z… » jamais attribuées.
// Garde-fous (demandes du 25/12/2026) :
//  (1) un contrat, une carte verte ou une facture d'assurance n'est JAMAIS un sinistre, en 5 langues ;
//  (2) un numéro de fichier, de facture ou de contrat n'est JAMAIS pris pour une plaque ;
//  (3) un PDF qui réunit deux documents est découpé (contrat + carte verte) ;
//  (4) « 1.234,56 », « 1 234,56 » et « 1,234.56 » donnent le même montant ;
//  (5) rien d'écrit = rien de renvoyé (jamais une valeur inventée).
import fs from 'fs';
import assert from 'assert';
import { DOCUMENTS } from '../fixtures/documents-lus.mjs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
new Function('window', fs.readFileSync(path.join(ROOT, 'assets', 'js', 'lecture-document.js'), 'utf8'))(window);
const FP = window.FP;

let ok = 0, ko = 0;
const test = (nom, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + nom + '\n     ' + (e.message || e)); } };
const FLOTTE = [{ immat: 'ZZ-101-ZZ' }, { immat: 'B-ZZ 4321', vin: 'WZZZZZ0Z0ZZ000001' }, { immat: 'ZZ-202-ZZ' }, { immat: '0000 ZZZ' }];
const lire = (pages, nom, vehicules) => FP.lireTexte(pages, { nom, vehicules: vehicules || FLOTTE });

// ---------- Allemand : le cas de la vidéo, réécrit avec des données inventées ----------
const CONTRAT_DE = ['Musterversicherung AG\nVersicherungsschein zur Kraftfahrzeugversicherung\nVersicherungsscheinnummer: 987654321012\nVersicherungsnehmer: Beispiel GmbH\nAmtliches Kennzeichen: B-ZZ 4321\nFahrzeug-Ident.-Nr.: WZZZZZ0Z0ZZ000001\nVersicherungsbeginn: 01.02.2026\nVersicherungsablauf: 01.01.2027\nIhre Kfz-Haftpflicht- und Vollkaskoversicherung mit Selbstbeteiligung 500 EUR',
  'Leistungen im Schadenfall\nWir sind für Sie da. Melden Sie einen Schaden bitte sofort unter der Rufnummer der Schadenabteilung.\nKfz-Haftpflicht, Teilkasko und Vollkasko sind eingeschlossen.',
  'Beitragsübersicht\nJahresbeitrag 1.234,56 EUR\nVersicherungsteuer 19 % 197,11 EUR',
  'Allgemeine Bedingungen für die Kraftfahrtversicherung (AKB). Der Versicherungsnehmer hat die Obliegenheiten zu beachten.',
  'INTERNATIONALE VERSICHERUNGSKARTE FÜR KRAFTVERKEHR\nINTERNATIONAL MOTOR INSURANCE CARD\nCARTE INTERNATIONALE D\'ASSURANCE AUTOMOBILE\nGültig vom 01.02.2026 bis 31.01.2027\nKennzeichen B-ZZ 4321',
  'Hinweise zur Internationalen Versicherungskarte: bitte im Fahrzeug mitführen.'];
test('allemand : contrat + carte verte dans le même PDF → deux parties, jamais un sinistre', () => {
  const r = lire(CONTRAT_DE, 'Vertrag_7300_AB12.pdf');
  assert.strictEqual(r.type, 'contrat-assurance'); assert.strictEqual(r.langue, 'de');
  assert.deepStrictEqual(r.sections.map((s) => s.type), ['contrat-assurance', 'attestation-assurance']);
  assert.deepStrictEqual(r.sections.map((s) => s.pages), [[1, 2, 3, 4], [5, 6]]);
  assert.deepStrictEqual(r.plaques, ['B-ZZ 4321']); assert.strictEqual(r.inconnue, '');
  assert.strictEqual(r.vin, 'WZZZZZ0Z0ZZ000001'); assert.strictEqual(r.champs.numeroPolice, '987654321012');
  assert.strictEqual(r.champs.dateDebut, '2026-02-01'); assert.strictEqual(r.champs.prime, 1234.56);
});
test('allemand : facture d\'assurance (« Beitragsrechnung ») → facture d\'assurance, montants exacts', () => {
  const r = lire(['Musterversicherung AG\nBeitragsrechnung\nRechnungsnummer: 2026-0045871\nRechnungsdatum: 15.01.2026\nVersicherungsscheinnummer 987654321012\nAmtl. Kennzeichen B-ZZ 4321\nKfz-Haftpflicht 640,00 EUR\nVollkasko 397,45 EUR\nNettobeitrag', 'Nettobetrag 1.037,45 EUR\nVersicherungsteuer 19 % 197,11 EUR\nGesamtbetrag 1.234,56 EUR\nBitte überweisen Sie den Betrag bis zum 01.02.2026.'], 'Rechnung_0045871.pdf');
  assert.strictEqual(r.type, 'facture-assurance'); assert.deepStrictEqual(r.plaques, ['B-ZZ 4321']);
  assert.strictEqual(r.champs.montantTTC, 1234.56); assert.strictEqual(r.champs.montantHT, 1037.45); assert.strictEqual(r.champs.montantTVA, 197.11);
  assert.strictEqual(r.champs.date, '2026-01-15'); assert.strictEqual(r.champs.numero, '2026-0045871');
});
test('allemand : « Rechnung » ordinaire d\'une compagnie (sans le mot Beitragsrechnung) → facture d\'assurance quand même', () => {
  const r = lire('Rechnung\nRechnungs-Nr. 4711-2026\nKfz-Versicherung für das Fahrzeug B ZZ 4321\nGesamtbetrag inkl. Versicherungsteuer 1.234,56 €');
  assert.strictEqual(r.type, 'facture-assurance'); assert.deepStrictEqual(r.plaques, ['B-ZZ 4321']); assert.strictEqual(r.champs.montantTTC, 1234.56);
});
test('allemand : déclaration de dégât → constat ; expertise → rapport d\'expertise', () => {
  assert.strictEqual(lire('Schadenmeldung zur Kfz-Versicherung\nSchadennummer 55-1234\nUnfallhergang: Auffahrunfall auf dem Parkplatz\nUnfallgegner: unbekannt').type, 'constat');
  assert.strictEqual(lire('Kfz-Gutachten\nSachverständiger: Dipl.-Ing. Muster\nReparaturkosten netto 2.000,00 EUR').type, 'rapport-expertise');
});

// ---------- Anglais, espagnol, italien ----------
test('anglais : police, certificat, facture, échéance', () => {
  assert.strictEqual(lire('Motor Insurance Policy\nPolicy Schedule\nPolicy number: MP-00012345\nPolicyholder: Example Ltd\nEffective from 1 March 2026').type, 'contrat-assurance');
  const c = lire('CERTIFICATE OF MOTOR INSURANCE\nRegistration mark of vehicle insured: see below\nRegistration number: ZZ12 ZZZ\nValid from 01/03/2026 to 28/02/2027');
  assert.strictEqual(c.type, 'attestation-assurance'); assert.strictEqual(c.inconnue, 'ZZ12 ZZZ'); assert.deepStrictEqual(c.plaques, []);
  const f = lire('INVOICE\nInvoice number: INV-778812\nInvoice date: 12 March 2026\nAnnual motor fleet insurance premium\nInsurance Premium Tax (12%) £120.00\nTotal amount due £1,120.00');
  assert.strictEqual(f.type, 'facture-assurance'); assert.strictEqual(f.champs.montantTTC, 1120); assert.strictEqual(f.champs.date, '2026-03-12');
  assert.strictEqual(lire('Renewal notice\nYour motor policy is due for renewal on 1 March 2027\nAnnual premium £1,120.00').type, 'avis-echeance-prime');
});
test('espagnol : póliza, factura, parte de accidente', () => {
  const p = lire('Póliza de seguro de automóvil\nTomador del seguro: Ejemplo SL\nNúmero de póliza: 0123456789\nMatrícula: 0000 ZZZ\nFecha de efecto: 01/02/2026');
  assert.strictEqual(p.type, 'contrat-assurance'); assert.strictEqual(p.langue, 'es'); assert.deepStrictEqual(p.plaques, ['0000 ZZZ']); assert.strictEqual(p.champs.numeroPolice, '0123456789');
  const f = lire('FACTURA\nNúmero de factura: F2026-0099\nFecha de emisión: 05/02/2026\nCambio de aceite y filtros. Mano de obra\nBase imponible 100,00 €\nIVA 21% 21,00 €\nTotal a pagar 121,00 €');
  assert.strictEqual(f.type, 'facture-entretien'); assert.strictEqual(f.champs.montantTTC, 121); assert.strictEqual(f.champs.montantHT, 100); assert.strictEqual(f.champs.montantTVA, 21);
  assert.strictEqual(lire('Declaración amistosa de accidente de automóvil\nVehículo A\nVehículo B\nFecha del accidente 03/02/2026').type, 'constat');
});
test('italien : polizza, carta verde, fattura, perizia', () => {
  assert.strictEqual(lire('Polizza di assicurazione veicoli\nContraente: Esempio Srl\nNumero di polizza: 55443322\nTarga: ZZ 000 ZZ\nDecorrenza 01/02/2026').type, 'contrat-assurance');
  assert.strictEqual(lire('CARTA VERDE\nCertificato internazionale di assicurazione\nTarga ZZ 000 ZZ\nvalida dal 01/02/2026').type, 'attestation-assurance');
  const f = lire('Fattura n. 2026/118 del 10/02/2026\nTagliando completo, manodopera e cambio olio\nImponibile 200,00 €\nIVA 22% 44,00 €\nTotale fattura 244,00 €');
  assert.strictEqual(f.type, 'facture-entretien'); assert.strictEqual(f.champs.montantTTC, 244); assert.strictEqual(f.champs.montantHT, 200);
});

// ---------- Français : les documents d'assurance se distinguent entre eux et des sinistres ----------
test('français : contrat, attestation, avis d\'échéance, avenant, résiliation, facture', () => {
  const t = (s) => lire(s).type;
  assert.strictEqual(t('CONDITIONS PARTICULIÈRES\nVotre contrat d\'assurance automobile\nNuméro de police : 123 456\nEn cas de sinistre, appelez le numéro au dos.\nFranchise en cas de sinistre responsable : 500 €'), 'contrat-assurance');
  assert.strictEqual(t('ATTESTATION D\'ASSURANCE\nCarte internationale d\'assurance automobile\nVéhicule ZZ-101-ZZ valable du 01/01/2026 au 31/12/2026'), 'attestation-assurance');
  assert.strictEqual(t('AVIS D\'ÉCHÉANCE\nVotre prime annuelle 2026\nMontant TTC 890,50 €'), 'avis-echeance-prime');
  assert.strictEqual(t('AVENANT N° 3 au contrat flotte\nDate d\'effet 01/03/2026 : ajout du véhicule ZZ-202-ZZ'), 'avenant-assurance');
  assert.strictEqual(t('Résiliation de votre contrat d\'assurance\nDate d\'effet de la résiliation : 31/12/2026'), 'resiliation-assurance');
  assert.strictEqual(t('FACTURE N° 2026-55\nPrime d\'assurance automobile flotte\nTotal TTC 1 234,56 €'), 'facture-assurance');
});
test('français : sinistre, expertise, amende, entretien, carburant, devis, carte grise, contrôle technique, permis', () => {
  const t = (s) => lire(s).type;
  assert.strictEqual(t('CONSTAT AMIABLE D\'ACCIDENT AUTOMOBILE\nVéhicule A\nVéhicule B\nCirconstances de l\'accident'), 'constat');
  assert.strictEqual(t('RAPPORT D\'EXPERTISE\nExpert automobile : Cabinet Exemple\nN° de sinistre : 26-0001'), 'rapport-expertise');
  assert.strictEqual(t('AVIS DE CONTRAVENTION\nAmende forfaitaire : 68 €\nAmende minorée : 45 €'), 'avis-amende');
  assert.strictEqual(t('FACTURE N° F-8821\nRévision constructeur, vidange, main d\'œuvre\nTotal TTC 312,00 €'), 'facture-entretien');
  assert.strictEqual(t('Facture n° 0009912\nCarte carburant : Gazole 45,20 L\nMontant TTC 81,36 €'), 'facture-carburant');
  assert.strictEqual(t('DEVIS N° D-120\nRemplacement plaquettes de freins\nBon pour accord'), 'devis-entretien');
  assert.strictEqual(t('CERTIFICAT D\'IMMATRICULATION\nA. ZZ-101-ZZ\nDate de première immatriculation 01/02/2020'), 'carte-grise');
  assert.strictEqual(t('PROCÈS-VERBAL DE CONTRÔLE TECHNIQUE PÉRIODIQUE\nRésultat : favorable\nProchain contrôle avant le 01/02/2028'), 'controle-technique');
  assert.strictEqual(t('PERMIS DE CONDUIRE\nRépublique française\nNom : EXEMPLE'), 'permis');
});

// ---------- Plaques ----------
test('un numéro de fichier, de facture ou de contrat n\'est jamais une plaque', () => {
  const r = lire('FACTURE N° ZZ1012026\nContrat ZZ101ZZ7788\nRéférence client AZZ-101-ZZ9\nTotal TTC 12,00 €', 'ZZ-101-ZZ.pdf');
  assert.deepStrictEqual(r.plaques, [], 'morceau d\'un autre numéro : pas une plaque'); assert.strictEqual(r.inconnue, '');
});
test('plaque de la flotte reconnue quelle que soit son écriture', () => {
  for (const s of ['Véhicule ZZ101ZZ immatriculé en France depuis 2020', 'véhicule zz-101-zz immatriculé en France depuis 2020', 'véhicule ZZ 101 ZZ immatriculé en France depuis 2020', 'véhicule ZZ·101·ZZ immatriculé en France depuis 2020']) assert.deepStrictEqual(lire(s).plaques, ['ZZ-101-ZZ'], s);
});
test('plusieurs véhicules dans un même document', () => assert.deepStrictEqual(lire('Relevé de parc 2026 : véhicules ZZ-101-ZZ et ZZ-202-ZZ assurés au tiers').plaques, ['ZZ-101-ZZ', 'ZZ-202-ZZ']));
test('plaque inconnue : seulement à côté de son libellé, et jamais un nombre seul', () => {
  assert.strictEqual(lire('Attestation d\'assurance\nImmatriculation : ZZ-909-ZZ valable du 01/01/2026').inconnue, 'ZZ-909-ZZ');
  assert.strictEqual(lire('Attestation d\'assurance\nImmatriculation : 123456789 à compléter par le souscripteur').inconnue, '');
  assert.strictEqual(lire('Attestation d\'assurance\nDossier ZZ-909-ZZ enregistré au siège de la compagnie').inconnue, '');
});
test('le VIN retrouve le véhicule quand la plaque n\'est pas écrite', () => assert.deepStrictEqual(lire('Fahrzeugschein\nFahrzeug-Identifizierungsnummer WZZZZZ0Z0ZZ000001\nErstzulassung 01.02.2020').plaques, ['B-ZZ 4321']));
test('jamais la plaque d\'une autre société : seules les plaques fournies sont cherchées', () => assert.deepStrictEqual(lire('Véhicule ZZ-101-ZZ assuré à compter du 01/01/2026 par la compagnie', '', [{ immat: 'ZZ-303-ZZ' }]).plaques, []));

// ---------- Montants et dates ----------
test('montants : toutes les écritures', () => {
  for (const s of ['1.234,56', '1 234,56', '1 234,56 €', '1,234.56', "1'234.56", '1234,56', '1234.56', 'EUR 1.234,56']) assert.strictEqual(FP.montantLu(s), 1234.56, s);
  assert.strictEqual(FP.montantLu('1.234'), 1234); assert.strictEqual(FP.montantLu('12,5'), 12.5); assert.strictEqual(FP.montantLu('68'), 68); assert.strictEqual(FP.montantLu('-12,00'), -12);
  assert.strictEqual(FP.montantLu(''), null); assert.strictEqual(FP.montantLu('néant'), null);
});
test('dates : toutes les écritures, et jamais une date impossible', () => {
  for (const s of ['2026-02-01', '01/02/2026', '1.2.2026', '01.02.26', '1er février 2026', '1. Februar 2026', '1 February 2026', '1 de febrero de 2026', '1 febbraio 2026', 'February 1, 2026']) assert.strictEqual(FP.dateLue(s), '2026-02-01', s);
  assert.strictEqual(FP.dateLue('31/02/2026'), ''); assert.strictEqual(FP.dateLue('45/13/2026'), ''); assert.strictEqual(FP.dateLue('abc'), '');
});
// Relecture du 26/12/2026 : un total partiel n'est jamais le TTC, et HT + TVA = TTC.
const F = (...l) => lire('Garage Exemple\nFACTURE N° F-77\nDate : 03/12/2026\n' + l.join('\n')), triplet = (r) => [r.champs.montantHT, r.champs.montantTVA, r.champs.montantTTC, r.doute];
test('« Total TVA », « Total main d\'oeuvre » ou « Total pièces » ne sont jamais pris pour le TTC', () => {
  assert.deepStrictEqual(triplet(F('Total HT 500,00', 'Total TVA 100,00', 'Total TTC 600,00')), [500, 100, 600, false]);
  assert.deepStrictEqual(triplet(F('Total main d\'oeuvre 200,00', 'Total pièces 300,00', 'Total HT 500,00', 'TVA 20,00 % 100,00', 'Total 600,00')), [500, 100, 600, false]);
});
test('TVA sur la même ligne que sa base : le montant qui tombe juste ; rien ne tombe juste = doute', () => {
  assert.deepStrictEqual(triplet(F('Total HT 500,00', 'TVA 20,00 % 500,00 100,00', 'Total TTC 600,00')), [500, 100, 600, false]);
  assert.deepStrictEqual(triplet(F('Total HT 500,00', 'TVA 90,00', 'Total TTC 600,00')), [500, 90, 600, true]);
});
test('prime : l\'annuelle TTC, jamais le HT, une garantie ni une mensualité ; plusieurs possibles = on ne tranche pas', () => {
  const p = (...l) => { const r = lire('Assurance Exemple\nContrat d\'assurance automobile\nNuméro de police : 12345678\n' + l.join('\n')); return [r.champs.prime, r.doute]; };
  assert.deepStrictEqual(p('Prime annuelle HT 1 000,00', 'Prime annuelle TTC 1 200,00'), [1200, false]); assert.deepStrictEqual(p('Prime annuelle HT 1 000,00 TTC 1 200,00'), [1200, false]);
  assert.deepStrictEqual(p('Prime bris de glace 80,00', 'Prime vol 95,00', 'Prime totale TTC 1 200,00'), [1200, false]); assert.deepStrictEqual(p('Prime mensuelle TTC 100,00', 'Prime annuelle TTC 1 200,00'), [1200, false]);
  assert.deepStrictEqual(p('Prime bris de glace 80,00', 'Prime vol 95,00'), [undefined, true]); assert.deepStrictEqual(p('Prime annuelle : 1 200,00 €'), [1200, false]);
});
test('plaque écrite avec des tirets longs, ou collée à un mot', () => {
  for (const s of ['ZZ\u2011101\u2011ZZ', 'ZZ\u2013101\u2013ZZ']) assert.deepStrictEqual(lire('Certificat d\'immatriculation\nImmatriculation : ' + s + '\nDate de première immatriculation 01/02/2020').plaques, ['ZZ-101-ZZ']);
});
// 37 documents de tous les jours, en 5 langues (relecture du 26/12/2026) : la valeur attendue, ou un doute. Jamais une valeur fausse donnée pour sûre.
test('montants, dates, avoirs et primes : 37 documents variés', () => {
  const ecarts = [], f = (nom, txt, att) => { const r = FP.lireTexte(txt, { vehicules: [] }), c = r.champs, o = { ttc: c.montantTTC, ht: c.montantHT, tva: c.montantTVA, date: c.date, num: c.numero, prime: c.prime, doute: r.doute, avoir: r.avoir }; for (const k in att) if (o[k] !== att[k]) ecarts.push(nom + ' : ' + k + ' attendu ' + att[k] + ', lu ' + o[k]); };
  const DOC=(...l)=>'Garage Exemple\nFACTURE N° F-2026-11\n'+l.join('\n');
  f('simple',DOC('Date de facture : 03/12/2026','Total HT 100,00','TVA 20 % 20,00','Total TTC 120,00'),{ttc:120,ht:100,tva:20,date:'2026-12-03',num:'F-2026-11',doute:false});
  f('acompte lignes',DOC('Total HT 1 000,00','TVA 200,00','Total TTC 1 200,00','Acompte versé 400,00','Net à payer 800,00'),{ttc:1200,ht:1000,tva:200,doute:false});
  f('acompte tableau',DOC('Total HT TVA Total TTC Acompte','1 000,00 200,00 1 200,00 400,00','Net à payer 800,00'),{ttc:1200,ht:1000,tva:200,doute:false});
  f('déjà réglé',DOC('Total 1 200,00','Total déjà réglé 400,00'),{ttc:1200,doute:true});
  f('net a payer seul',DOC('Total HT 100,00','TVA 20,00','Net à payer 120,00'),{ttc:120,doute:false});
  f('soldée',DOC('Total HT 100,00','TVA 20,00','Total TTC 120,00','Déjà payé 120,00','Net à payer 0,00'),{ttc:120,doute:false});
  f('paid en',"Garage Example\nINVOICE\nInvoice number INV-2026-7\nInvoice date 03/12/2026\nTotal due 500.00\nTotal paid 200.00",{ttc:500,doute:true});
  f('savings',"Garage Example\nINVOICE\nInvoice number INV-2026-7\nTotal 500.00\nTotal savings 60.00",{ttc:500});
  f('solde précédent',DOC('Solde précédent 80,00','Total TTC 120,00','Total à payer 200,00'),{ttc:120});
  f('circulation',DOC('Date de mise en circulation : 12/03/2021','Date de facture : 03/12/2026','Total TTC 120,00'),{date:'2026-12-03'});
  f('échéance avant',DOC("Date d'échéance : 31/01/2027",'Date : 03/12/2026','Total TTC 120,00'),{date:'2026-12-03'});
  f('échéance seule',DOC("Date d'échéance : 31/01/2027",'Total TTC 120,00'),{date:undefined});
  f('erstzulassung',"Werkstatt Beispiel\nRECHNUNG\nRechnungsnummer: 2026-55\nDatum Erstzulassung 12.03.2021\nRechnungsdatum 03.12.2026\nNettobetrag 400,00\nMwSt 19 % 76,00\nGesamtbetrag 476,00",{date:'2026-12-03',ttc:476,ht:400,tva:76,doute:false});
  f('due date',"INVOICE\nInvoice No INV-2026-7\nDue date 31/01/2027\nInvoice date 03/12/2026\nNet amount 400.00\nVAT 20% 80.00\nTotal incl. VAT 480.00",{date:'2026-12-03',ttc:480,ht:400,tva:80});
  f('avoir',"Garage Exemple\nAVOIR N° AV-2026-02\nSur facture n° F-2026-05\nDate : 10/12/2026\nTotal HT 100,00\nTVA 20,00\nTotal TTC 120,00",{ttc:-120,ht:-100,tva:-20,num:'AV-2026-02',avoir:true,doute:false});
  f('avoir signe',"Garage Exemple\nAVOIR N° AV-2026-02\nTotal HT - 100,00\nTVA - 20,00\nTotal TTC - 120,00 €",{ttc:-120,ht:-100,tva:-20});
  f('avoir signe après',"Garage Exemple\nAVOIR\nTotal HT 100,00-\nTVA 20,00-\nTotal TTC 120,00-",{ttc:-120});
  f('gutschrift',"Werkstatt Beispiel\nGutschrift\nGutschriftsnummer: GS-2026-9\nzur Rechnung RE-2026-5\nNettobetrag 400,00\nMwSt 76,00\nGesamtbetrag 476,00",{ttc:-476,num:'GS-2026-9'});
  f('credit note',"Garage Example\nCREDIT NOTE\nCredit note number CN-2026-3\nAgainst invoice INV-2026-1\nNet amount 400.00\nVAT 80.00\nTotal incl. VAT 480.00",{ttc:-480,num:'CN-2026-3'});
  f('verbe avoir',DOC('Nous vous remercions de nous avoir confié votre véhicule','Pour avoir une copie, contactez-nous','Total TTC 120,00'),{ttc:120,avoir:false});
  f('signe hors avoir',DOC('Total TTC - 120,00'),{ttc:120,doute:true});
  f('éco-taxe',DOC('Pneus 4 x 100,00','Eco-taxe 5,00','Total HT 405,00','TVA 20 % 81,00','Total TTC 486,00'),{ttc:486,ht:405,tva:81,doute:false});
  f('it',"Officina Esempio\nFattura n. 2026-44\nData fattura: 03/12/2026\nImponibile 100,00\nIVA 22% 22,00\nTotale fattura 122,00",{ttc:122,ht:100,tva:22,date:'2026-12-03'});
  f('es',"Taller Ejemplo\nFactura nº 2026-44\nFecha de factura: 03/12/2026\nBase imponible 100,00\nIVA 21% 21,00\nTotal factura 121,00",{ttc:121,ht:100,tva:21});
  const PRI=(...l)=>"Assurance Exemple\nContrat d'assurance automobile\nNuméro de police : 12345678\n"+l.join('\n'), ALL=(...l)=>"Beispiel Versicherung AG\nVersicherungsschein\nVersicherungsschein-Nr.: 12345678\n"+l.join('\n');
  for (const [n,t,v,d] of [['mens. de',ALL('Monatsbeitrag 99,00 EUR'),undefined,true],['trim. de',ALL('Vierteljahresbeitrag inkl. Versicherungsteuer 300,00'),undefined,true],['viertelj.',ALL('Beitrag vierteljährlich 300,00'),undefined,true],['halbj.',ALL('Halbjahresbeitrag 600,00'),undefined,true],['par mois',PRI('Prime TTC : 100,00 € par mois'),undefined,true],['/mois',PRI('Cotisation 89,90 €/mois'),undefined,true],['nette',PRI('Prime annuelle nette 1 000,00','Taxes 200,00','Prime annuelle TTC 1 200,00'),1200,false],['nette seule',PRI('Prime annuelle nette 1 000,00'),undefined,true],['zzgl',ALL('Jahresbeitrag 1.000,00','zzgl. Versicherungsteuer 190,00'),undefined,true],['inkl',ALL('Jahresbeitrag inkl. Versicherungsteuer: 1.428,00 EUR'),1428,false],['simple',PRI('Prime annuelle : 1 200,00 €'),1200,false],['mens+an',PRI('Prime mensuelle 100,00','Prime annuelle TTC 1 200,00'),1200,false]]) f('prime '+n,t,{prime:v,doute:d});
  assert.deepStrictEqual(ecarts, []);
});
// Troisième relecture du 26/12/2026. Un montant n'est « sûr » que PROUVÉ : HT + TVA = TTC, et aucun total plus grand dans le document.
test('montants prouvés, dates collées à leur libellé, vrais avoirs seulement : documents variés', () => {
  const ecarts = [], f = (nom, txt, att) => { const r = FP.lireTexte(txt, { vehicules: [] }), c = r.champs, o = { ttc: c.montantTTC, ht: c.montantHT, tva: c.montantTVA, date: c.date, num: c.numero, prime: c.prime, debut: c.dateDebut, fin: c.dateFin, doute: r.doute, avoir: r.avoir }; for (const k in att) if (o[k] !== att[k]) ecarts.push(nom + ' : ' + k + ' attendu ' + att[k] + ', lu ' + o[k]); };
  const G = (...l) => 'Garage Exemple\nFACTURE N° GT-1001\nDate : 01/12/2026\n' + l.join('\n'), T = ['Total HT 100,00', 'TVA 20 % 20,00', 'Total TTC 120,00'], sur = { ttc: 120, ht: 100, tva: 20, doute: false, avoir: false, num: 'GT-1001', date: '2026-12-01' };
  // Avoir : seulement si le document porte CE titre. Une ligne qui parle d'un avoir ne change jamais le signe.
  for (const l of ['Avoir disponible sur votre compte : 35,00 €', 'Avoir à déduire 50,00', 'Avoir n° AV-12 déduit', 'Avoir n° AV-12 déduit 50,00', 'Avoir fiscal : néant', 'Déduction avoir n° A-55 : -80,00', 'Vous pouvez avoir un duplicata sur demande']) f('facture + « ' + l + ' »', G(l, ...T), sur);
  f('Gutschrift citée', 'Werkstatt Beispiel\nRECHNUNG\nRechnungsnummer: 2026-55\nRechnungsdatum 03.12.2026\nGutschrift Altteile bereits berücksichtigt\nNettobetrag 400,00\nMwSt 19 % 76,00\nGesamtbetrag 476,00', { ttc: 476, avoir: false, num: '2026-55', doute: false });
  f('avoir à droite de l\'en-tête', 'Garage Exemple AVOIR N° AV-2026-02\nDate : 10/12/2026\nSur facture n° F-5 du 01/11/2026\n' + T.join('\n'), { ttc: -120, avoir: true, num: 'AV-2026-02', date: '2026-12-10' });
  f('avoir commercial', 'Garage Exemple\nAVOIR COMMERCIAL N° AV-9\nDate : 10/12/2026\n' + T.join('\n'), { ttc: -120, avoir: true });
  f('titre double', G('AVOIR N° AV-9', 'Total TTC 120,00'), { ttc: 120, avoir: false, doute: true });
  // Libellés de totaux
  f('total facture HT / TTC', G('Total facture HT 100,00', 'TVA 20 % 20,00', 'Total facture TTC 120,00'), sur);
  f('total de la facture H.T.', G('Total de la facture H.T. 100,00', 'T.V.A. 20,00', 'Total de la facture T.T.C. 120,00'), sur);
  f('total entre parenthèses', G('Total (HT) 100,00 €', 'TVA (20 %) 20,00 €', 'Total (TTC) 120,00 €'), sur);
  f('total € TTC', G('Total € HT 100,00', 'TVA 20,00', 'Total € TTC 120,00'), sur);
  f('net à payer TTC', G('Total HT 100,00', 'TVA 20,00', 'NET A PAYER TTC 120,00 €'), sur);
  f('total général', G('Total général HT 100,00', 'TVA 20,00', 'Total général TTC 120,00'), sur);
  f('acompte cité sans montant', G('Acompte de 30 % à la commande', 'Total HT 100,00', 'TVA 20,00', 'Net à payer 120,00', 'Aucun acompte versé'), sur);
  f('mention TTC en pied', G('Total HT 100,00', 'TVA 20,00', 'Total 120,00', 'Nos prix s\'entendent TTC'), sur);
  f('ohne MwSt', 'Werkstatt Beispiel\nRECHNUNG\nRechnungsnummer: 2026-55\nGesamtbetrag ohne MwSt 100,00\nMwSt 19 % 19,00\nGesamtbetrag inkl. MwSt 119,00', { ttc: 119, ht: 100, tva: 19, doute: false });
  f('sin IVA', 'Taller Ejemplo\nFACTURA\nNúmero de factura: 2026-55\nImporte total sin IVA 100,00\nIVA 21 % 21,00\nImporte total 121,00', { ttc: 121, ht: 100, tva: 21, doute: false });
  // Plusieurs totaux
  f('deux véhicules', G('ZZ-901-ZZ', 'Total HT 200,00', 'TVA 40,00', 'Total TTC 240,00', 'ZZ-902-ZZ', 'Total HT 300,00', 'TVA 60,00', 'Total TTC 360,00', 'Net à payer 600,00'), { ttc: 600, ht: 500, tva: 100, doute: false });
  f('deux véhicules, total général', G('Total HT 200,00', 'TVA 40,00', 'Total TTC 240,00', 'Total HT 300,00', 'TVA 60,00', 'Total TTC 360,00', 'Total général TTC 600,00'), { ttc: 600 });
  f('deux totaux, rien ne tranche', G('Total TTC 240,00', 'Total TTC 360,00'), { doute: true });
  f('part assurance', G('Montant total 1 000,00', 'Part assurance 900,00', 'Net à payer client 100,00'), { ttc: 1000, doute: true });
  f('part assurance prouvée', G('Total HT 833,33', 'TVA 166,67', 'Montant total 1 000,00', 'Part assurance 900,00', 'Net à payer client 100,00'), { ttc: 1000, ht: 833.33, tva: 166.67, doute: false });
  for (const m of ['Avance', 'Arrhes', 'Acompte versé']) f(m, G('Montant total 1 200,00', m + ' 400,00', 'Net à payer 800,00'), { ttc: 1200, doute: true });
  f('avant remise', G('Total TTC avant remise 360,00', 'Remise fidélité 36,00', 'Total HT 270,00', 'TVA 54,00', 'Total TTC 324,00'), { ttc: 324, ht: 270, tva: 54, doute: false });
  f('montant TTC par ligne', G('Vidange montant TTC 100,00', 'Filtre montant TTC 116,00', 'Total HT 180,00', 'TVA 36,00', 'Total TTC 216,00'), { ttc: 216, ht: 180, tva: 36, doute: false });
  f('TVA sans HT, taux impossible', G('Base 100,00', 'TVA 20,00', 'Total TTC 100,00'), { doute: true });
  f('capital social', G(...T, 'SARL au capital de 10 000,00 €'), sur);
  f('cumul', G(...T, 'Cumul annuel des achats : montant total 5 400,00'), { ttc: 120, doute: false });
  // Dates
  const D = (...l) => 'Garage Exemple\n' + l.join('\n') + '\n' + T.join('\n');
  f('facture n° … du', D('FACTURE N° GT-1001 du 02/12/2026', 'Date d\'entrée : 24/11/2026'), { date: '2026-12-02', num: 'GT-1001' });
  f('fattura … del', 'Officina Esempio\nFattura n. 312/2026 del 01/12/2026\nTotale fattura 122,00', { date: '2026-12-01' });
  f('Rechnung … vom', 'Werkstatt Beispiel\nRechnung Nr. 2026-7 vom 03.12.2026\nGesamtbetrag 119,00', { date: '2026-12-03' });
  for (const l of ['Date des travaux : 20/11/2026', 'Date intervention : 14/10/2026', 'Date entrée atelier 24/11/2026', 'Date de réception 24/11/2026', 'Date prochain contrôle : 24/11/2027']) { f(l, D('FACTURE N° GT-1001', l), { date: undefined }); f(l + ' + émise', D('FACTURE N° GT-1001', l, 'Émise le 01/12/2026'), { date: '2026-12-01' }); f(l + ' + date', D('FACTURE N° GT-1001', l, 'Date 01/12/2026'), { date: '2026-12-01' }); }
  f('date + échéance même ligne', D('FACTURE N° GT-1001', 'Date : 02/12/2026 Échéance : 01/01/2027'), { date: '2026-12-02' });
  f('échéance puis date même ligne', D('FACTURE N° GT-1001', 'Échéance : 01/01/2027 Date : 02/12/2026'), { date: '2026-12-02' });
  f('date + paiement', D('FACTURE N° GT-1001', 'Date 03/12/2026 Mode de paiement : virement'), { date: '2026-12-03' });
  f('facture du … au …', D('FACTURE N° GT-1001 du 01/11/2026 au 30/11/2026', 'Date : 02/12/2026'), { date: '2026-12-02' });
  f('ville, le', D('FACTURE N° GT-1001', 'Lyon, le 4 décembre 2026'), { date: '2026-12-04' });
  // Prime et période
  const P = (...l) => 'Assurance Exemple\nContrat d\'assurance automobile\nNuméro de police : 12345678\n' + l.join('\n');
  f('trimestre par ses dates', P('Période du 01/01/2027 au 31/03/2027', 'Cotisation TTC 210,54 €'), { prime: undefined, doute: true });
  f('année par ses dates', P('Cotisation TTC du 01/01/2027 au 31/12/2027 : 842,15 €'), { prime: 842.15, doute: false });
  f('ni période ni « annuel »', P('Cotisation TTC 210,54 €'), { prime: undefined, doute: true });
  f('deux véhicules, même prime', P('ZZ-101-ZZ prime annuelle TTC 500,00', 'ZZ-202-ZZ prime annuelle TTC 500,00'), { prime: undefined, doute: true });
  f('carte verte', 'ATTESTATION D\'ASSURANCE\nVéhicule ZZ-101-ZZ\nValable du 01/01/2026 au 31/12/2026', { debut: '2026-01-01', fin: '2026-12-31' });
  assert.deepStrictEqual(ecarts, []);
});
// 15 factures et avoirs mis en page comme de vrais (en-tête, lignes, mentions) : [TTC, HT, TVA, date, doute] ; null = peu importe.
const VRAIS = [
['AD garage',`SARL GARAGE DU PONT au capital de 8 000,00 €
12 rue des Lilas 69000 LYON
Tél 04 00 00 00 00   SIRET 000 000 000 00000
FACTURE N° FA2612-0045
Date facture : 08/12/2026   Date échéance : 07/01/2027
Véhicule : ZZ-101-ZZ   Km : 45 210   Date MEC 03/04/2022
Réf Désignation Qté P.U. HT Remise Montant HT
FO12 Filtre à huile 1,00 14,50 0,00 14,50
HUI Huile 5W30 5,00 12,00 0,00 60,00
MO Main d'oeuvre 1,50 70,00 0,00 105,00
Taux Base HT Montant TVA
20,00 179,50 35,90
Total HT 179,50 €
Total TVA 35,90 €
Total TTC 215,40 €
Acompte 0,00 €
Net à payer 215,40 €
Pénalités de retard : 3 fois le taux légal. Indemnité forfaitaire de 40,00 €`,[215.4,179.5,35.9,'2026-12-08',false]],
['centre auto',`CENTRE AUTO EXEMPLE
Facture du 05/12/2026 N° 7781234
Client : SOCIETE EXEMPLE
Pneu 205/55 R16   4   89,90   359,60
Montage équilibrage 4 15,00 60,00
Remise fidélité -20,00
Sous-total HT 333,00
TVA 20% 66,60
Total TTC 399,60
Total des points fidélité 399
Réglé par CB 399,60`,[399.6,333,66.6,'2026-12-05',false]],
['deux taux',`Carrosserie Exemple
FACTURE n° 2026/451
Le 02/12/2026
Total HT 20 % : 500,00
Total HT 10 % : 100,00
TVA 20 % 100,00
TVA 10 % 10,00
Total TTC 710,00`,[710,600,110,'2026-12-02',false]],
['pare-brise',`VITRAGE EXEMPLE
FACTURE N° VX-9981
Date d'intervention : 01/12/2026
Date de facturation : 03/12/2026
Montant total HT 650,00
Montant TVA 130,00
Montant total TTC 780,00
Prise en charge assurance 680,00
Franchise à votre charge 100,00`,[780,650,130,'2026-12-03',false]],
['peage',`Facture n° MK12345678
Date de facture 30/11/2026
Période du 01/11/2026 au 30/11/2026
Total consommations HT 83,33
TVA (20,00%) 16,67
NET A PAYER TTC 100,00 €
Prélèvement le 15/12/2026`,[100,83.33,16.67,'2026-11-30',false]],
['tableau',`Garage Exemple
FACTURE F-12 du 04/12/2026
Total HT TVA Total TTC
100,00 20,00 120,00`,[null,null,null,'2026-12-04',null]],
['sans TVA auto-entrepreneur',`Lavage Exemple
Facture n° 45
Date : 09/12/2026
Lavage complet 60,00
Total 60,00
TVA non applicable, art. 293 B du CGI`,[60,undefined,undefined,'2026-12-09',false]],
['location',`LOUEUR EXEMPLE
FACTURE N° L-20261201
Date de la facture : 01/12/2026
Loyer financier ZZ-101-ZZ HT 300,00
Prestations HT 80,00
Total HT 380,00
Total TVA 20,00% 76,00
Total TTC 456,00
Montant déjà facturé au titre du contrat 5 472,00`,[456,380,76,'2026-12-01',false]],
['de Werkstatt',`Werkstatt Beispiel GmbH
RECHNUNG Nr. 2026-998
Datum: 07.12.2026
Lieferdatum: 05.12.2026
Arbeitslohn 200,00
Teile 150,00
Summe netto 350,00
19,00 % MwSt. 66,50
Gesamtsumme 416,50
Zahlbar bis 21.12.2026`,[416.5,350,66.5,'2026-12-07',null]],
['it',`Officina Esempio SRL
FATTURA n. 88 del 06/12/2026
Totale imponibile 150,00
Totale IVA 22% 33,00
Totale documento 183,00
Netto a pagare 183,00`,[183,150,33,'2026-12-06',false]],
['es',`Taller Ejemplo
Factura Nº 2026/77 Fecha 03/12/2026
Base imponible 250,00
IVA 21% 52,50
TOTAL 302,50 €`,[302.5,250,52.5,'2026-12-03',false]],
['en',`Example Motors Ltd
TAX INVOICE
Invoice No: 55120   Date: 04/12/2026
Subtotal 200.00
VAT @ 20% 40.00
Total 240.00
Amount paid 0.00
Balance due 240.00`,[240,200,40,'2026-12-04',false]],
['avoir vrai',`GARAGE EXEMPLE
AVOIR
N° A-778 du 11/12/2026
Annule la facture n° F-700 du 20/11/2026
Total HT -100,00
TVA -20,00
Total TTC -120,00`,[-120,-100,-20,'2026-12-11',false]],
['escompte',`Fournisseur Exemple
Facture N° 900
Date : 10/12/2026
Total HT brut 1 000,00
Remise 5 % 50,00
Total HT net 950,00
TVA 190,00
Total TTC 1 140,00`,[1140,950,190,'2026-12-10',false]],
['ht dans ligne',`Garage X
Facture N° 901
Date : 10/12/2026
Total HT 100,00 TVA 20,00 Total TTC 120,00`,[120,100,20,'2026-12-10',false]],
];
test('factures complètes, telles qu\'on les reçoit', () => VRAIS.forEach(([nom, texte, att]) => { const r = lire(texte), c = r.champs, o = [c.montantTTC, c.montantHT, c.montantTVA, c.date, r.doute]; assert.deepStrictEqual(o.map((x, i) => (att[i] === null ? null : x)), att, nom); }));
// Le filet principal : sur plus de 150 documents écrits sans connaître le lecteur, AUCUNE valeur fausse ne doit passer sans avertissement, et les
// factures ordinaires ne doivent presque jamais en déclencher un (sinon plus personne ne les lit).
test('plus de 150 documents variés : aucune valeur fausse donnée pour sûre, peu de doutes inutiles', () => {
  const faux = []; let ordinaires = 0, doutes = 0;
  for (const [nom, ordinaire, att, texte] of DOCUMENTS) {
    const r = lire(texte), c = r.champs, o = { ttc: c.montantTTC, ht: c.montantHT, tva: c.montantTVA, date: c.date, num: c.numero, prime: c.prime, debut: c.dateDebut, fin: c.dateFin, police: c.numeroPolice };
    if (ordinaire) { ordinaires++; if (r.doute) doutes++; } if (r.doute) continue;
    for (const k of Object.keys(o)) if (k in att && o[k] !== undefined && o[k] !== att[k]) faux.push(nom + ' : ' + k + ' lu ' + o[k] + ', attendu ' + att[k]); if ('avoir' in att && r.avoir !== att.avoir) faux.push(nom + ' : avoir');
  }
  assert.deepStrictEqual(faux, []); assert.ok(doutes <= ordinaires * .05, doutes + ' doutes sur ' + ordinaires);
});
test('rien d\'écrit = rien de renvoyé', () => {
  for (const s of ['', '   ', ['', ''], 'Page 1', null]) { const r = lire(s, 'ZZ-101-ZZ facture.pdf'); assert.strictEqual(r.type, ''); assert.deepStrictEqual(r.plaques, []); assert.deepStrictEqual(r.champs, {}); }
  const c = lire('Bonjour, veuillez trouver ci-joint le document demandé. Cordialement, le service client'); assert.strictEqual(c.type, ''); assert.strictEqual(c.confiance, 'faible'); assert.deepStrictEqual(c.champs, {});
});

if (ko) { console.error('\n❌ lecture-document : ' + ko + ' échec(s), ' + ok + ' ok'); process.exit(1); }
console.log('✓ lecture-document : ' + ok + ' tests OK');

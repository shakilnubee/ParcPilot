// Parc Pilot — point de départ des données, VOLONTAIREMENT VIDE.
//
// ⚠️ Ce fichier est PUBLIC : n'importe qui peut l'ouvrir sans se connecter (dépôt et site).
// Il ne doit JAMAIS contenir la moindre donnée d'une société, même « anonymisée » : une plaque, une
// facture, un numéro d'avis ou un montant suffisent à identifier un client et ses salariés.
// Les vraies données viennent uniquement de Supabase, APRÈS connexion, filtrées par société ; le
// premier affichage vient du cache du navigateur (clé par société, cf. seedFromCache dans app.js).
//
// Contrôle bloquant : scripts/check-bugs.mjs refuse ce fichier s'il contient autre chose que ces 4 listes vides.
// Besoin de données dans un test ? → tests/fixtures/flotte-fictive.js (jeu 100 % inventé).
window.FP_DATA = { vehicules: [], amendes: [], factures: [], conducteurs: [] };

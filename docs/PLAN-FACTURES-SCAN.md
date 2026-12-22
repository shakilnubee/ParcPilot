# Chantier Factures / Scan IA — feuille de route

> Validé par l'utilisateur (22/12/2026). Objectif : filtres multi-sélection partout, une
> catégorie unique **« Entretien et réparation »**, des **types d'intervention multiples** par
> facture, un scan IA plus fiable (lecture, jamais deviner), une **ventilation financière**, des
> contrôles de cohérence, un indicateur de confiance, et une cohérence totale entre les points
> d'import (scan unitaire, mail « À vérifier », import par lot). **Aucune donnée perdue, aucune
> régression**, chaque lot livré par **branche + PR testée**, migrations Supabase **testées sur
> staging d'abord** puis prod **avec accord explicite**.

## A. État des lieux (lecture seule, fait)

- `factures.type` (text) porte **la catégorie** : `entretien` (204), `réparation` (117),
  `carburant` (64), `autre` (29), `achat` (29), `leasing` (20), `sinistre` (17), `ulys` (11),
  `peage` (10). `factures.categorie` (text) est **vide partout** (501/501).
- Un seul moteur de scan : `FP.scanIA(file, docType, promptOverride, opts)` → Edge `scan-doc`
  (Claude Haiku). Le prompt vit dans `FP.SCAN_PROMPT` (app.js) — modifiable sans redéployer l'edge.
- Helpers de périmètre existants (source unique) : `FP.estEntretien(f)` = type ∈ {entretien,
  réparation} (tolérant accents) ; `FP.coutFactureExploit(f)` = type ∉ {leasing, sinistre, achat,
  cession}. Déjà utilisés par dashboard / budget / TCO / stats / rapport mensuel.
- `factures` n'a **aucune colonne jsonb** pour des sous-types ou une ventilation → il en faut une
  (`interventions`), sur le modèle de la colonne jsonb `pieces` déjà en place (mapping auto
  snake↔camel, renvoyée telle quelle par PostgREST).

## B. Décisions d'architecture

1. **Catégorie unique « Entretien et réparation »** à l'affichage/saisie. En base, `type` reste
   `entretien`/`réparation` (zéro migration de données, rétro-compat) ; l'UI les regroupe sous un
   seul libellé. Les helpers `FP.estEntretien`/`FP.coutFactureExploit` restent la **source unique**.
2. **Types d'intervention multiples** par facture → nouvelle colonne **`factures.interventions`
   (jsonb)**, liste de `{type, libelle?, montantHT?, montantTTC?}`. Taxonomie partagée
   `FP.INTERVENTION_TYPES` (+ types personnalisés par société, plus tard). Rétro-compat : facture
   sans interventions ⇒ `[]` (le helper `FP.factureInterventions` normalise null→[]).
3. **Ventilation financière** : la somme des `interventions[].montantTTC` doit être cohérente avec
   `montantTTC` (contrôle de tolérance, jamais de validation silencieuse d'un écart).
4. **Scan : lire, jamais deviner** — s'ancrer sur les libellés, contrôler HT+TVA=TTC, proposer les
   types détectés mais laisser l'utilisateur confirmer. Indicateur de confiance 🟢🟠🔴 par champ.
5. **Cohérence des points d'import** : scan unitaire, mail « À vérifier », import par lot
   produisent **le même modèle** (mêmes types, même ventilation, même anti-doublon `FP.dupe`).

## C. Découpage en lots (chaque lot = 1 PR testée)

| Lot | Contenu | Risque | Supabase |
|----|---------|--------|----------|
| **0 — Modèle + migration** ⬅️ en cours | Colonne `factures.interventions` jsonb (additive) ; helpers `FP.INTERVENTION_TYPES` + `FP.factureInterventions(f)` ; mapping FP.db ; tests. **Aucune UI.** | Faible | Migration additive **staging d'abord**, prod avec accord |
| **1 — Catégorie unifiée** | UI « Entretien et réparation » (saisie + filtres + affichage) sans toucher `type` en base ; libellé centralisé. | Faible | Non |
| **2 — Types d'intervention (UI)** | Sélection multi-types sur la fiche facture + scan, écrits dans `interventions`. | Moyen | Écrit la colonne du Lot 0 |
| **3 — Ventilation financière** | Montants par intervention + contrôle somme = TTC + affichage. | Moyen | Écrit `interventions[].montant*` |
| **4 — Filtres multi-sélection partout** | Généraliser les filtres multi-sélect (factures d'abord) : catégorie, types, fournisseur, véhicule, conducteur, période. | Moyen | Non |
| **5 — Scan fiabilisé + confiance** | Prompt enrichi (types détectés, ancrage libellé), indicateur 🟢🟠🔴, 2ᵉ passe sur incohérence HT+TVA≠TTC. | Moyen | Non (prompt app.js) |
| **6 — Reclassification + assistant** | Reclasser les anciennes factures (proposition, jamais auto), questions assistant IA sur types/ventilation. | Moyen | Lecture seule |

## D. Garde-fous (toute la durée)

- `node scripts/check-bugs.mjs .` + `npm run test:node` verts avant chaque PR ; e2e vert avant fusion.
- Après modif `app.js`/`supabase-client.js` : `node scripts/build-min.mjs` + bump `?v=` partout.
- Tout bug corrigé = test de non-régression. Anti-XSS `FP.esc`. Isolation multisociété respectée.
- Migrations **idempotentes**, rollback en commentaire, testées **staging** avant prod ; prod =
  accord explicite + note `supabase/migrations/JOURNAL.md`.

## E. Avancement

- [x] **Lot 0** — modèle + migration (`interventions` jsonb + helpers + mapping + tests)
- [x] Lot 1 — catégorie unifiée « Entretien et réparation » (affichage + filtre + formulaire + graphique ; `type` stocké inchangé, helper `FP.factureCategorieLabel`/`Key`)
- [x] Lot 2 — types d'intervention (UI : picker formulaire + fiche, écriture colonne interventions)
- [ ] Lot 3 — ventilation financière + contrôle somme
- [ ] Lot 4 — filtres multi-sélection partout
- [ ] Lot 5 — scan fiabilisé + indicateur de confiance
- [ ] Lot 6 — reclassification anciennes factures + assistant IA

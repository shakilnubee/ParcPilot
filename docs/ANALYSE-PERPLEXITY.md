# Analyse — Perplexity AI pour Parc Pilot (avis & recommandations)

> Étude demandée le 22/12/2026. **Aucune installation, aucun abonnement, aucune modification de Parc
> Pilot ou de Supabase n'a été faite** — ce document est une recommandation à valider. Règle d'or
> reprise de la demande : **Perplexity ne reçoit que des informations PUBLIQUES** ; jamais de plaque,
> facture, contrat, PII conducteur, ni clé API client.

## 0. Résumé exécutif (ma reco)

| Sujet | Reco | Pourquoi |
|---|---|---|
| **MCP dans Claude Code** (pour moi) | ✅ **Oui, utile** | Recherche web **temps réel + sourcée** pour la veille (réglementaire, fiscale, concurrence). **Complémentaire** à Context7 (qui ne fait QUE la doc technique de librairies), pas un doublon. Coût quasi nul à mon rythme. |
| **Dans Parc Pilot** | ✅ **Oui, mais ciblé** | 4 fonctions à **vraie valeur** (veille réglementaire, veille fiscale/barèmes, rappels constructeurs, restrictions de circulation). Le reste : soit déjà couvert, soit à faible ROI, soit mieux fait par une API dédiée. |
| **Confidentialité** | ⚠️ **Conditionnel** | OK **uniquement** si on n'envoie que du public, et après avoir **activé le « Zero Data Retention » par écrit** (il n'est **pas** par défaut sur l'API). |
| **Coût** | 🟢 **Faible** | Quelques **centimes par requête**. À **mettre en cache** (1 requête/jour partagée entre tous les clients) + **plafonner** comme le scan IA — sinon ça peut déraper. |

**En une phrase** : Perplexity est un **excellent moteur de veille web sourcée**, à utiliser pour **mes recherches** et pour **3-4 modules d'information publique** de Parc Pilot, avec un **cache mutualisé** et un **garde-fou de coût**, **jamais** sur des données client.

---

## 1. Ce qu'est Perplexity (capacités réelles, fin 2026)

Perplexity = moteur de **recherche web augmentée par IA** : il **cherche sur le web en direct**, lit les pages, et renvoie une **réponse rédigée AVEC ses sources** (citations). C'est sa différence clé avec Claude/OpenAI/Gemini « nus » (qui répondent de mémoire, cutoff daté, sans sources vérifiables).

**API « Sonar »** — modèles :
- **`sonar`** : rapide, économique (recherche web + citations).
- **`sonar-pro`** : qualité supérieure, recherches plus profondes.
- **`sonar-reasoning` / `-reasoning-pro`** : raisonnement multi-étapes.
- **`sonar-deep-research`** : rapport fouillé multi-sources (lent, plus cher).
- **Search API / Context API** : recherche brute / contexte, sans rédaction.

**MCP officiel** : `@perplexity-ai/mcp-server` (outils `perplexity_search`, `perplexity_reason`, `perplexity_context`) — repo [perplexityai/modelcontextprotocol](https://github.com/perplexityai/modelcontextprotocol). Des forks communautaires plus anciens exposent `perplexity_ask` ([chatmcp/perplexity-mcp](https://github.com/chatmcp/perplexity-mcp), [julianduque/perplexity-ask-mcp](https://github.com/julianduque/perplexity-ask-mcp)).

---

## 2. Intégration dans Claude Code (MCP) — apporte-t-elle vraiment quelque chose ?

**Oui, et c'est complémentaire, pas un doublon :**

| Outil | Rôle | Recouvrement |
|---|---|---|
| **Context7** (déjà là) | Doc technique **à jour de librairies/API** (Supabase, Chart.js…) | Aucun avec Perplexity |
| **WebSearch / WebFetch** (déjà là) | Recherche web + lecture de page | **Partiel** — Perplexity fait mieux la **synthèse multi-sources sourcée** |
| **Perplexity MCP** (proposé) | **Veille web synthétique et sourcée** : réglementation auto, barèmes fiscaux, actualité marché, concurrence | Nouveau |

- **Intérêt** : pour tes demandes de **veille réglementaire/fiscale**, d'**analyse concurrentielle** et de **recherche documentaire non-technique**, Perplexity donne une réponse **synthétique + sources** en un appel, là où `WebSearch` me demande plusieurs recherches + lectures. Gain de **temps et de fiabilité** (sources citées = vérifiables).
- **Limite honnête** : je dispose **déjà** de `WebSearch`/`WebFetch` (j'ai écrit cette analyse avec). Perplexity **n'est pas indispensable** — c'est un **confort** (meilleure synthèse sourcée). Pour la doc **technique**, **Context7 reste supérieur** (versions exactes des librairies).
- **Coût pour moi** : négligeable à mon rythme (quelques requêtes par session).

**Reco MCP** : installable si tu veux, **optionnel**. Commande type (à faire TOI, avec TA clé) :
`claude mcp add perplexity --env PERPLEXITY_API_KEY=… -- npx -y @perplexity-ai/mcp-server`. **Je ne l'installe pas sans ton feu vert.**

---

## 3. Intégration dans Parc Pilot — grille par fonctionnalité

Légende : **Intérêt / Valeur commerciale** 🟢 fort · 🟠 moyen · 🔴 faible. **Faisabilité** : via Edge Function `perplexity` (même modèle que `scan-doc`, clé côté serveur), résultat **mis en cache** par société/jour. **Fréquence** = combien d'appels. **Coût** ≈ centimes/appel (voir §5).

### 3A. Les 12 fonctions que tu as listées

| # | Fonction | Intérêt | Valeur co. | Faisabilité | Fréquence | Risques | Sources typiques |
|---|---|---|---|---|---|---|---|
| 1 | **Veille réglementaire auto** (lois, normes, obligations flotte) | 🟢 | 🟢 | Moyenne | 1×/semaine (cache global) | Réponse imprécise → **toujours citer la source + « à vérifier »** | service-public.fr, legifrance, securite-routiere |
| 2 | **Veille fiscale & barèmes** (TVS, malus, taxe polluants) | 🟢 | 🟢 | Moyenne | 1×/semaine + pic janvier | **Ne jamais appliquer un barème lu par IA sans validation** (cf. règle TVS 2027 déjà en place) | economie.gouv, impots.gouv, service-public |
| 3 | **Rappels constructeurs** (campagnes de rappel par modèle/VIN) | 🟢 | 🟢 | Moyenne | 1×/mois par marque (cache) | VIN = donnée **sensible** → chercher par **marque/modèle/année** seulement, **pas par VIN** | rappel.conso.gouv.fr, sécurité routière |
| 4 | **Restrictions de circulation** (ZFE, vignettes Crit'Air, pics pollution) | 🟢 | 🟢 | Moyenne | 1×/semaine par ville | Règles **très locales et mouvantes** → citer la source officielle de la ville | ZFE des métropoles, Bison Futé |
| 5 | **Prix des carburants** | 🟠 | 🟠 | **Faible via Perplexity** | quotidien | ⚠️ **API dédiée existe et gratuite** (prix-carburants.gouv.fr) → **ne pas** passer par Perplexity (moins fiable, plus cher) | prix-carburants.gouv.fr (API open data) |
| 6 | **Aides gouvernementales** (bonus, prime conversion, aides locales) | 🟠 | 🟠 | Moyenne | 1×/mois | Montagne d'aides locales variables → risque d'info périmée | service-public, ademe |
| 7 | **Analyse du marché automobile** | 🟠 | 🟠 | Moyenne | ponctuel | Généraliste, peu actionnable pour un gestionnaire de flotte | presse spécialisée, argus |
| 8 | **Comparaison de véhicules** | 🟠 | 🟠 | Moyenne | ponctuel (à l'achat) | Données techniques parfois approximatives → croiser | constructeurs, argus |
| 9 | **Recherche de fournisseurs** (garages, carrossiers près d'un lieu) | 🔴 | 🟠 | **Doublon** | — | ⚠️ **Déjà fait** par Google Maps (`google-maps` edge + bouton « Garages à proximité ») → **ne pas dupliquer** | — |
| 10 | **Enrichissement de l'assistant IA** | 🟠 | 🟠 | Moyenne | à la demande | ⚠️ L'assistant répond sur **TES données** (privé) ; Perplexity = **web public** → bien **séparer** les deux modes, ne jamais mélanger | web public |
| 11 | **Enrichissement des rapports mensuels** | 🟠 | 🟠 | Moyenne | 1×/mois | Mélanger veille publique et chiffres privés dans un PDF = risque de confusion → **encadré « veille » distinct** | web public |
| 12 | **Veille concurrentielle** | 🟠 | 🔴 | Moyenne | ponctuel | Peu de valeur pour **tes clients** (c'est **ta** veille à toi, éditeur) ; utile pour **toi**, pas dans le produit | web |

### 3B. Mes propres idées (en tenant compte de l'existant)

| Idée | Intérêt | Valeur co. | Pourquoi c'est malin |
|---|---|---|---|
| **A. Fiche « Infos publiques » par véhicule** | 🟢 | 🟢 | Un onglet qui agrège, **par modèle** (pas par plaque) : rappels constructeur ouverts, restrictions ZFE applicables, prix catalogue indicatif. Réutilise 1,3,4 ci-dessus, **une seule place**. |
| **B. Alerte « nouveau barème / nouvelle règle »** dans Suivi & alertes | 🟢 | 🟢 | Une veille §1/§2 qui **crée une alerte** quand une règle change (ex. « TVS 2027 publiée »), avec lien source. S'intègre à l'onglet Alertes **déjà en place**. |
| **C. Assistant : bouton « 🌐 Chercher sur le web »** | 🟠 | 🟠 | Dans l'assistant IA, un **2ᵉ bouton explicite** (séparé des réponses sur données privées) qui envoie **la question reformulée publique** à Perplexity. L'utilisateur **choisit** → zéro fuite involontaire. |
| **D. Aide à la contestation d'amende** (jurisprudence/procédure publique) | 🟠 | 🟢 | Perplexity cherche la **procédure officielle** de contestation (délais, motifs recevables) — **info publique**, jamais les détails de l'amende du client. |

---

## 4. Complémentarité Perplexity / Claude / OpenAI / Gemini

| Moteur | Point fort | Rôle idéal dans Parc Pilot |
|---|---|---|
| **Perplexity** | **Recherche web temps réel + sources** | **Veille** (règles, barèmes, rappels, ZFE) — *info publique* |
| **Claude** (déjà : scan + assistant) | Raisonnement, lecture fine de documents, FR | **Scan de factures/amendes**, **assistant** sur données privées (déjà en place, Haiku) |
| **OpenAI / Gemini** | Alternatives scan/vision, multimodal | **Repli/benchmark** possible du scan ; pas nécessaire aujourd'hui |

**Principe directeur** : **Perplexity = web public** ; **Claude = tes données privées**. On ne **mélange jamais** les deux dans un même appel. Un seul moteur par besoin (règle « source unique »).

---

## 5. Coûts (ordre de grandeur, fin 2026)

Sources tierces concordantes (pas la grille officielle — à reconfirmer sur docs.perplexity.ai) :
- **`sonar`** : ~**1 $ / 1 $** par million de tokens entrée/sortie **+** frais de recherche **~5 à 12 $ / 1 000 requêtes**.
- **`sonar-pro`** : ~**3 $ / 15 $** + **~6 à 14 $ / 1 000 requêtes**.
- **`sonar-deep-research`** : ~**2 $ / 8 $** + recherches à **5 $ / 1 000**.
- **Par requête** : ~**0,005 à 0,014 $** (soit **moins d'1,5 centime**).

Références : [Puter (juin 2026)](https://developer.puter.com/tutorials/perplexity-api-pricing/) · [Spheron](https://www.spheron.network/blog/perplexity-sonar-api-pricing-vs-self-hosted-rag/) · [OpsLyft](https://www.opslyft.com/blog/perplexity-pricing) · [Krater](https://krater.ai/blog/perplexity-pricing) · [whichAI](https://whichai.fyi/blog/perplexity-sonar-api-pricing-2026/).

**Conséquence pratique** : la veille (§1-4, 6) est **partagée entre TOUTES les sociétés** (la règle TVS est la même pour tous) → **1 requête mise en cache/jour**, pas une par client. À ce rythme : **quelques euros/mois** au total. **Garde-fou obligatoire** : réutiliser le **plafond IA par société** déjà en place (`ia_usage`/`fp_ia_consommer`) ou un plafond global, **fail-open**.

---

## 6. Confidentialité & conservation des données ⚠️ (le point le plus important)

- **Entraînement** : Perplexity déclare **ne pas entraîner** ses modèles sur les données **API** / Entreprise.
- **Zero Data Retention (ZDR)** : ⚠️ **PAS activé par défaut** sur l'API d'après les sources récentes — il faut le **demander/activer** (parfois par accord écrit / compte éligible). **Ne jamais supposer** que c'est en zéro-rétention.
- **RGPD** : fournisseur **hors UE** (données pouvant transiter aux US) → à encadrer si on envoie quoi que ce soit de non-trivial.

Références : [Strac (2026)](https://www.strac.io/blog/perplexity-data-privacy) · [vdf.ai (par plan)](https://vdf.ai/blog/is-perplexity-safe-for-confidential-information/) · [geo-tool RGPD](https://www.geo-tool.com/en/blog/perplexity-gdpr-2026-data-protection-policies-explained) · [cape.co](https://www.cape.co/blog/perplexity-ai-data-privacy-policy) · [Standard Compute (rétention)](https://standardcompute.com/providers/perplexity).

**Règles à graver si on intègre** (reprise de ta consigne) :
1. **Jamais** de plaque, VIN, n° de facture/contrat, nom/PII conducteur, montants client, clé API dans une requête Perplexity.
2. On n'envoie que des **termes publics** : « barème TVS 2027 », « ZFE Paris Crit'Air 2026 », « rappel constructeur MG ZS 2024 » (marque/modèle/année, **pas** le VIN).
3. **Activer ZDR par écrit** auprès de Perplexity **avant** toute mise en prod.
4. Clé API **côté serveur** (Edge Function + secret Supabase), **jamais** côté client ; **plafond de coût** + **cache mutualisé**.
5. Pas de duplication : **prix carburants** = API gouvernementale gratuite ; **garages** = Google Maps déjà en place.

---

## 7. Recommandations & prochaines étapes (à valider par toi)

**Ce que je recommande, par ordre de valeur :**
1. **(Gratuit, pour moi)** M'autoriser le **MCP Perplexity** dans Claude Code pour la veille — *optionnel*, tu me donnes une clé, je l'ajoute. Améliore mes recherches réglementaires/fiscales.
2. **(Petit)** Idée **B** : alerte « nouvelle règle/barème » dans Suivi & alertes (veille mutualisée, 1 req/jour, cache). Fort ROI, faible coût.
3. **(Moyen)** Idées **A + D** : onglet « Infos publiques » par modèle (rappels + ZFE) et aide-contestation d'amende (procédure publique).
4. **Ne pas faire** : prix carburants via Perplexity (API gouv gratuite), recherche de garages (déjà Google Maps), veille concurrentielle **dans le produit** (c'est ta veille d'éditeur).

**Avant toute implémentation**, il faudra ton accord explicite pour : (a) une **clé API Perplexity** + **ZDR activé**, (b) une **Edge Function `perplexity`** (clé serveur + cache + plafond), (c) le **périmètre exact** des fonctions retenues.

**Je n'installe rien et ne code rien tant que tu n'as pas validé.** Dis-moi lesquelles des pistes 1-4 tu veux, et je te fais un plan d'implémentation détaillé (sans toucher la prod avant accord).

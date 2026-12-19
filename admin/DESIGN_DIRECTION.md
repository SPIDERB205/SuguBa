# SuguBa Admin — Direction artistique et architecture UI

> Document de référence pour la refonte visuelle de l'administration.
> Branche de travail obligatoire : `admin/refonte-modules`.
> Ne jamais modifier `main` dans le cadre de cette refonte.

## 1. Décision de conception

Approche retenue : **hybride**. S'inspirer des bonnes pratiques des marketplaces premium et des dashboards SaaS (hiérarchie, navigation, cartes, tableaux, filtres), puis construire un langage visuel propre à SuguBa. Ne pas importer un template complet qui imposerait une nouvelle architecture ou remplacerait les écrans métier existants.

Objectifs :
- rendre l'administration immédiatement lisible et professionnelle ;
- harmoniser tous les modules avec un système de composants commun ;
- améliorer la navigation, la densité des données et les états interactifs ;
- conserver intégralement les fonctionnalités, permissions, appels API, validations et règles métier ;
- adapter l'expérience aux écrans desktop, tablette et mobile.

## 2. Identité visuelle

### Palette proposée

| Rôle | Couleur | Usage |
|---|---|---|
| Vert forêt | `#123C32` | Navigation, titres forts, éléments de marque |
| Vert profond | `#1B5143` | Actions principales et états actifs |
| Vert doux | `#E7F0EB` | Fonds d'états positifs, sélections |
| Ivoire | `#F7F5EF` | Fond général de l'application |
| Blanc | `#FFFFFF` | Cartes, panneaux et formulaires |
| Or doux | `#C49A55` | Accent de marque, éléments premium ponctuels |
| Encre | `#18231F` | Texte principal |
| Gris ardoise | `#66736D` | Texte secondaire |
| Bordure | `#E5E9E4` | Séparateurs et contours |
| Danger | `#B94A48` | Erreurs et actions destructives |
| Attention | `#B7791F` | Alertes et éléments à vérifier |

L'or reste un accent, jamais une couleur dominante. Les couleurs de statut doivent rester sémantiques et identiques dans tous les modules.

### Typographie et formes
- Police principale : Inter, avec fallback système.
- Titres de page : 26–30 px ; titres de section : 17–20 px ; corps : 14–15 px ; aides et métadonnées : 12–13 px.
- Échelle d'espacement basée sur 4/8 px.
- Rayons : 10–12 px pour les contrôles, 16 px pour les cartes, 20 px pour les grands panneaux.
- Ombres très légères ; privilégier les bordures et la hiérarchie des surfaces.

## 3. Structure globale de l'application

### Shell connecté
```
AdminShell
├── Sidebar
│   ├── Brand / SuguBa
│   ├── Navigation groupée
│   ├── Indicateurs / badges contextuels
│   └── Profil, paramètres, déconnexion
└── MainArea
    ├── Topbar
    │   ├── Fil d'Ariane / titre de page
    │   ├── Recherche contextuelle
    │   ├── Notifications
    │   └── Actualiser / actions de page
    ├── Feedback global (erreur, succès)
    └── PageContent
        ├── PageHeader (titre, description, action)
        ├── KPI / résumé quand pertinent
        ├── Filtres et recherche du module
        ├── Contenu métier (table, cartes, graphiques)
        └── Pagination / panneaux de détail
```

### Navigation fonctionnelle à préserver

**Pilotage**
- Tableau de bord / Analytics

**Commerce**
- Boutiques (administration)
- Ma boutique (marchand)
- Catégories
- Produits et variantes
- Agents de boutique et permissions
- Commandes et suivi de livraison
- Promotions

**Communauté et opérations**
- Utilisateurs
- Clients et réclamations
- Livreurs

**Finance**
- Finances : vue générale, commissions, soldes commerçants, dépenses, journal comptable, rapports, clôture, rapprochement Mobile Money, reversements, audit
- Transactions et détails de paiement
- Paramètres des moyens de paiement

**Compte**
- Profil
- Paramètres administrateur ou marchand
- Notifications
- Déconnexion

La visibilité de chaque entrée reste pilotée par le rôle et les permissions existants. Ne pas exposer un écran à un rôle qui n'y avait pas accès.

## 4. Architecture UI par module

Chaque module garde ses composants et sa logique métier. On harmonise leur présentation avec les mêmes briques :

- `PageHeader` : titre, description, action principale.
- `KpiCard` : valeur, libellé, évolution éventuelle.
- `FilterBar` : recherche, filtres, période, réinitialisation.
- `DataTable` : en-tête, tri si déjà pris en charge, lignes, actions, état vide.
- `StatusBadge` : libellés et couleurs de statut cohérents.
- `DetailPanel` : fiche latérale ou panneau de détail.
- `FormSection` : champs groupés et aides contextuelles.
- `ConfirmDialog` : confirmation explicite des actions sensibles.
- `Pagination` : navigation et nombre de résultats.
- `FeedbackBanner` : succès, erreur, avertissement.
- `Skeleton` / `EmptyState` : chargement et absence de données.

### Cartographie des écrans

| Domaine | Présentation recommandée | Fonctions à préserver |
|---|---|---|
| Dashboard / Analytics | KPIs, graphiques, comparaisons, classements, période | analytics, rapports, actualisation |
| Boutiques | tableau + filtres de vérification/publication + fiche détaillée | création, édition, documents, validation, publication, désactivation |
| Ma boutique | résumé boutique et accès aux opérations autorisées | profil boutique et restrictions marchand |
| Produits | tableau catalogue + formulaire + panneau produit | images, variantes, stock, prix, catégorie, publication |
| Catégories | tableau hiérarchique | création, édition, suppression |
| Agents | sélecteur boutique + tableau des membres | rôles, permissions personnalisées, activation/désactivation |
| Commandes | KPIs + filtres + tableau + détail riche | client, marchand, articles, paiement, livraison, carte, litige, timeline, livreur, statuts, annulation |
| Promotions | formulaire structuré + liste des campagnes | code obligatoire, portée, ciblage produits, dates, limites, brouillon et statuts |
| Clients | KPIs + filtres + tableau + fiche client | profil, commandes, paiements, réclamations, activité, suspension |
| Livreurs | indicateurs + tableau + fiche opérationnelle | profils, disponibilité et gestion autorisée |
| Utilisateurs | tableau paginé et filtres | rôles, statuts, création, édition, désactivation, détails |
| Finances | navigation par sous-sections + indicateurs | commissions, soldes, dépenses, ledger, rapports, clôture, rapprochement, reversements, audit |
| Transactions | KPIs + filtres + historique + détail | période, fournisseur, statut, détails transactionnels |
| Paramètres paiement | formulaires dédiés | instructions et configuration autorisées |
| Profil / paramètres | formulaires et préférences | données de compte, paramètres selon rôle, déconnexion |

## 5. Principes d'interaction

- Les actions principales sont visibles et cohérentes ; les actions secondaires restent discrètes.
- Les actions destructives demandent confirmation et sont visuellement distinctes.
- Les formulaires conservent les validations, contraintes, messages et payloads existants.
- Une action en cours désactive uniquement les contrôles concernés et montre un état de progression.
- Les erreurs sont affichées près du contexte concerné ; les confirmations de succès sont non bloquantes.
- Les tableaux doivent rester lisibles avec beaucoup de données : colonnes prioritaires, alignement numérique, actions regroupées, défilement horizontal sur petit écran.
- Les filtres actifs doivent être identifiables et réinitialisables.
- Les statuts vérification et publication des boutiques restent deux informations distinctes.
- Les documents marchands, références/codes marchands et leurs états restent visibles dans le parcours de revue de boutique.

## 6. Responsive et accessibilité

- Desktop : sidebar fixe/repliable, contenu large et grilles multi-colonnes.
- Tablette : sidebar repliable, grilles réduites, filtres qui passent à la ligne.
- Mobile : navigation compacte, panneaux empilés, tables dans un conteneur défilant ou présentation en cartes lorsque cela ne masque aucune donnée.
- Focus clavier clairement visible ; libellés de champs explicites ; contrastes suffisants ; boutons avec zones tactiles adaptées.
- Respect de `prefers-reduced-motion`, animations courtes et jamais indispensables à la compréhension.

## 7. Contraintes techniques de la refonte

État constaté sur la branche au moment de la rédaction :
- application admin Vite + React 18 + TypeScript ;
- styles CSS organisés sous `admin/src/styles/` ;
- modules métiers déjà séparés sous `admin/src/components/` ;
- `App.tsx` porte actuellement le shell, l'authentification, la navigation et une partie des écrans catalogue.

Règles :
1. Garder React, TypeScript, Vite et les services API actuels.
2. Ne pas réécrire les appels API pour des raisons purement visuelles.
3. Ne pas déplacer la logique métier pendant une simple passe de design.
4. Introduire les composants partagés progressivement, sans casser les imports des modules.
5. Éviter d'ajouter une dépendance lourde pour les animations ou les icônes ; vérifier d'abord les dépendances déjà disponibles.
6. Ne pas injecter de données fictives dans les indicateurs de production.
7. Préserver les permissions, les contrôles d'accès et les règles d'affichage par rôle.
8. Tous les changements de cette refonte sont commités uniquement sur `admin/refonte-modules`.

## 8. Plan de réalisation

### Phase 1 — Fondations visuelles
- tokens CSS et typographie ;
- shell, sidebar, topbar et responsive ;
- boutons, champs, badges, panneaux, alertes et modales ;
- états de chargement et états vides.

### Phase 2 — Écrans à forte visibilité
- tableau de bord ;
- boutiques et catalogue ;
- commandes ;
- clients et livreurs.

### Phase 3 — Gestion et pilotage
- utilisateurs et permissions ;
- promotions ;
- finances et transactions ;
- paramètres, profil et notifications.

### Phase 4 — Contrôle de non-régression
- vérifier les rôles et permissions ;
- vérifier les actions CRUD, formulaires et uploads ;
- vérifier filtres, pagination, détails et modales ;
- vérifier les vues desktop/tablette/mobile ;
- exécuter le build TypeScript/Vite et corriger les erreurs constatées.

## 9. Critère de validation

La refonte est réussie lorsque l'interface est visuellement cohérente et premium, que chaque écran reste utilisable, et qu'aucune fonctionnalité, permission, règle métier, donnée ou intégration API existante n'a été perdue.

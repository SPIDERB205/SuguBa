# SuguBa Admin — direction artistique & architecture UI

## Décision
- Approche : **hybride** — shell applicatif premium et navigation claire, avec des vues métier denses (tables, filtres, panneaux de détails) pour préserver la productivité.
- Ton : **premium, sobre, local et fiable**. Pas d'effet « dashboard template » générique.
- Périmètre : administration React/Vite uniquement. Aucun changement backend, API, schéma Prisma ou application mobile.

## Direction artistique

### Palette
| Token | Valeur | Usage |
|---|---|---|
| Ink | `#17211F` | Texte principal, navigation |
| Forest | `#183C34` | Couleur de marque, actions principales |
| Forest deep | `#102C27` | Sidebar et états actifs |
| Gold | `#C49A55` | Accent premium, détails et focus |
| Canvas | `#F5F4EF` | Fond global |
| Surface | `#FFFFFF` | Cartes et panneaux |
| Muted | `#77817B` | Texte secondaire |
| Border | `#E7E8E1` | Séparateurs et contours |
| Success | `#287A58` | États positifs |
| Warning | `#A96E24` | En attente / attention |
| Danger | `#B84E4E` | Erreurs et actions destructives |

### Typographie et formes
- Police système moderne, hiérarchie nette, titres compacts et chiffres tabulaires.
- Cartes à rayon modéré (16–20 px), bordures fines, ombres diffuses.
- Boutons principaux forest, accent doré réservé aux détails importants.
- États métier toujours explicites par texte et couleur ; ne jamais communiquer un statut par la couleur seule.
- Animations courtes et discrètes ; respect de `prefers-reduced-motion`.

## Structure de l'application

### Shell persistant
1. **Sidebar** : identité SuguBa, navigation regroupée par activité, profil connecté, paramètres et déconnexion. Repliable, avec libellés accessibles.
2. **Topbar** : titre et contexte de la page, recherche contextuelle, notifications, actualisation.
3. **Zone de travail** : titre de module, indicateurs utiles, filtres, contenu métier, pagination et états vide/chargement/erreur.
4. **Détails et formulaires** : conserver les modales et panneaux existants, avec une hiérarchie visuelle cohérente.

### Navigation fonctionnelle
- Vue générale : tableau de bord et analytics.
- Commerce : boutiques, ma boutique, catégories, produits, commandes, promotions.
- Opérations : agents & permissions, livreurs.
- Relation & administration : utilisateurs, clients, réclamations.
- Finance : transactions et finances.
- Compte : profil et paramètres.

Les entrées restent conditionnées par le rôle et les permissions existantes. La refonte ne doit ni exposer une action non autorisée, ni retirer une action déjà disponible.

## Contrat de conservation fonctionnelle

La refonte est visuelle et structurelle. Elle conserve :
- authentification, session et contrôle d'accès par rôle/permission ;
- tableau de bord et données réelles ;
- CRUD boutiques, documents marchands, vérification et publication séparées ;
- catégories, produits, images multiples, variantes, prix, stock et publication ;
- agents de boutique et permissions personnalisées ;
- commandes, affectation des livreurs et statuts ;
- utilisateurs, clients, réclamations et livreurs ;
- promotions, paiements, transactions et finances ;
- notifications, recherche, filtres, détails, formulaires, confirmations, exports ;
- profil, paramètres, actualisation et retours d'erreur/succès.

Aucun endpoint ni modèle métier n'est renommé dans cette phase.

## Principes responsive et accessibilité
- Desktop : sidebar fixe/repliable et contenu fluide.
- Tablette : sidebar compacte, grilles réduites, filtres qui s'enroulent.
- Mobile : navigation utilisable, topbar empilée, tables scrollables, formulaires en une colonne.
- Focus clavier visible, contrastes suffisants, zones cliquables confortables, labels conservés.
- Les tableaux gardent leurs actions et leur défilement horizontal ; aucune colonne métier n'est supprimée.

## Ordre d'exécution
1. Installer les tokens et le thème global premium.
2. Harmoniser le shell (sidebar, topbar, fond, cartes, boutons, tableaux).
3. Harmoniser les composants métier et leurs états sans modifier leur logique.
4. Vérifier les vues à chaque rôle et les breakpoints.
5. Lancer le build TypeScript/Vite et corriger les régressions visuelles ou de compilation.

# SuguBa

SuguBa est une plateforme de commerce local composée d'une API NestJS, de deux interfaces React et de deux applications Flutter. Le projet couvre le catalogue public, les boutiques, les produits, les commandes, les abonnements commerciaux, les agents et leurs permissions.

## Architecture

```text
SuguBa/
├── backend/                 API NestJS, Prisma et PostgreSQL
├── admin/                   Interface d'administration React/Vite
├── web/                     Vitrine catalogue React/Vite
└── mobile/
    ├── apps/suguba_client/  Application mobile acheteur
    ├── apps/suguba_pro/     Application mobile marchand/agent
    └── packages/suguba_shared/ Modèles partagés et client API
```

## Fonctionnalités

### API

- Inscription client par pseudo et mot de passe, ou par Google après configuration ; authentification JWT.
- Comptes actifs, rôles et permissions par utilisateur.
- Boutiques, abonnements, vérification et publication.
- Produits, catégories, variantes, stock et commandes.
- Prix de gros par variante, en palier unique ou par tranches progressives.
- Upload d'images JPG, PNG et WebP, avec plusieurs images par produit.
- Agents de boutique avec permissions personnalisées.
- Gestion administrative des utilisateurs.
- Catalogue public filtrable par recherche, catégorie, quartier et stock.
- Protection contre la survente et restauration unique du stock lors des annulations.
- Disponibilité publique cohérente avec le statut de la boutique et de son abonnement.
- Favoris et discussions client-boutique persistants ; accès aux messages réservé au client, au propriétaire et aux agents autorisés.
- Statistiques administrateur et statistiques privées par boutique, agrégées côté serveur sur toutes les données.
- Alertes de stock par variante avec seuil configurable pour chaque boutique.

### Administration

- Tableau de bord basé sur les données réelles.
- CRUD boutiques, catégories, produits, utilisateurs, commandes et agents.
- Publication/dépublication manuelle des produits.
- Gestion du prix et du stock des variantes.
- Attribution des rôles et permissions.
- Configuration des paliers et du mode de calcul par variante.
- Upload et aperçu de plusieurs images produit.
- Photo de profil utilisateur.
- Recherche et affichage des détails.
- Graphiques d'activité, de ventes, de statuts, de moyens de paiement et de produits ; export CSV des commandes.

### Web et mobile

- Catalogue public connecté à l'API.
- Vitrine web avec boutiques publiques, panier par variante, connexion et suivi des commandes.
- Fiches produit et vitrines marchands sur le web et l'application client.
- Applications Flutter client et professionnelle.
- Favoris et discussions client sur le web et sur mobile ; réponses des boutiques dans SuguBa Pro.
- Panier avec création d'une commande par boutique.
- Checkout à la livraison ou par Mobile Money.
- Stockage sécurisé du token JWT.
- Sélection automatique de la boutique active dans SuguBa Pro.
- Tableau de bord réservé au propriétaire, recherche et détails des commandes, annulation autorisée, export CSV et modification du profil de boutique.

## Prérequis

- Node.js 20 ou supérieur.
- npm 10 ou supérieur.
- PostgreSQL 15 ou supérieur.
- Flutter stable avec Dart 3.14 ou supérieur.
- Git.

## Installation backend

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

Compléter `backend/.env` :

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/suguba?schema=public"
JWT_SECRET="remplacer-par-au-moins-32-caracteres-aleatoires"
JWT_EXPIRES_IN="15m"
CORS_ORIGINS="http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174"
PORT=3000
PUBLIC_API_URL="http://localhost:3000"
GOOGLE_CLIENT_IDS=""
DELIVERY_OTP_SECRET="remplacer-par-au-moins-32-caracteres-aleatoires"
```

Créer le schéma et charger les données de démonstration :

```powershell
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
```

Après une mise à jour du code, exécuter `npx prisma generate` puis
`npx prisma migrate deploy` avant de redémarrer l'API.

Le mot de passe de démonstration du seed peut être changé avec `SEED_PASSWORD`.

Créer ou mettre à jour le compte administrateur :

```powershell
npm run superadmin:create -- admin Admin@123 +22360000001 "Super Admin Suguba"
```

Démarrer l'API :

```powershell
npm run start:dev
```

L'API écoute par défaut sur `http://localhost:3000/api/v1`.

### Affectation et confirmation des livraisons

Les commandes confirmées peuvent être affectées à un compte `DRIVER` actif via
`PATCH /api/v1/orders/:id/driver` avec `{ "driverId": "<uuid>" }`.
La permission dédiée `orders.assign_driver` est accordée au propriétaire
marchand, à l'administrateur et au rôle de gestionnaire de boutique ; elle
n'est pas accordée aux agents commerciaux par défaut.

Le client (ou le marchand lorsqu'il est le client de la commande) demande le
code via `POST /api/v1/delivery/orders/:id/otp`. Le livreur affecté le saisit
via `POST /api/v1/delivery/orders/:id/confirm` avec `{ "otp": "123456" }`.
Le code est haché avec HMAC-SHA256, expire après 5 minutes, est limité à cinq
tentatives et les renvois sont espacés d'au moins 60 secondes. En
développement, l'API retourne `developmentOtp` pour permettre les tests.

**Prérequis production :** l'envoi SMS/WhatsApp n'est pas encore intégré.
L'émission du code est donc désactivée en production tant qu'un fournisseur
de notification n'est pas configuré. Définir `DELIVERY_OTP_SECRET` avec au
moins 32 caractères aléatoires dans l'environnement backend ; ne jamais
committer cette valeur. Ne pas activer les livraisons réelles avant
l'intégration et le test du canal de notification.

## Interfaces React

### Administration

```powershell
cd admin
npm install
npm run dev
```

URL locale habituelle : `http://localhost:5174`.

Dans « Utilisateurs », un administrateur peut ajouter ou modifier l'e-mail d'un
compte. L'adresse est facultative et unique, sans distinction de casse ; le
pseudo reste unique. Sur l'écran de connexion, saisir le pseudo ou l'adresse
e-mail, puis le mot de passe. Les comptes existants n'ont pas d'e-mail
tant qu'un administrateur ne le renseigne pas. L'adresse n'est pas encore
vérifiée par OTP.

Les rôles, permissions et dérogations individuelles sont enregistrés en base.
Le compte `admin` est le superadmin initial ; lui seul peut attribuer les rôles
globaux et modifier les permissions globales depuis « Utilisateurs ». Les
permissions sont vérifiées à chaque requête. Les droits restent limités par le
rôle et par l'accès aux boutiques : le propriétaire conserve la gestion des
permissions de ses agents dans sa boutique, y compris si un droit global leur a
été retiré. Le catalogue public reste accessible à tous. Les permissions
d'abonnement ne sont pas encore modifiables : leur contrôle n'est pas complet.

Pour cibler un autre backend :

```dotenv
VITE_API_BASE_URL=http://localhost:3000/api/v1
```

### Vitrine web

```powershell
cd web
npm install
npm run dev
```

URL locale habituelle : `http://localhost:5173`.

Le catalogue et le panier sont accessibles sans compte. Pour commander,
enregistrer des favoris ou discuter avec une boutique, il faut un compte client
ou marchand actif. Le panier est conservé pendant la connexion et en cas
d'expiration de session. La vitrine crée une commande par boutique et propose le paiement à la livraison :
le paiement Mobile Money en ligne n'est pas encore intégré. La session et le
panier web sont conservés uniquement pendant l'ouverture de la page. Si la
réponse d'une commande est incertaine, consulter les commandes avant de
réessayer afin d'éviter un doublon. Le prix affiché est vérifié lors de la
commande ; s'il a changé, retirer l'article et l'ajouter à nouveau après
actualisation du catalogue.

## Tableaux de bord et opérations marchandes

Les graphiques proposent 7, 30 ou 90 jours calendaires en UTC, jour courant
inclus. Ils regroupent les commandes selon leur date de création et leur
**statut actuel** : un changement de statut ou une annulation peut donc
modifier l'historique affiché. Le volume confirmé et le panier moyen incluent
les commandes confirmées, en livraison et livrées. Ils ne constituent pas une
preuve d'encaissement ; la répartition des moyens indique le moyen choisi.
Les compteurs de produits et les alertes de stock représentent l'état actuel.

Seul le propriétaire peut consulter les statistiques détaillées d'une boutique.
L'administration dispose d'une vue globale. Les alertes comptent séparément les
variantes en rupture et celles dont le stock positif est inférieur ou égal au
seuil de la boutique ; ce seuil est initialement de 5 et se modifie dans le
profil de boutique de SuguBa Pro.

L'export CSV contient toutes les commandes (il ne suit pas le filtre de
période du tableau) : l'administrateur exporte la plateforme et un marchand
ou agent autorisé exporte sa boutique. SuguBa Pro ouvre le menu de partage du
téléphone ; l'utilisateur choisit où enregistrer ou envoyer ce fichier.

### Connexion Google

Créer dans Google Cloud les identifiants OAuth correspondant aux plateformes
utilisées, et renseigner dans `GOOGLE_CLIENT_IDS` les ID clients autorisés
séparés par des virgules. Pour le web, définir `VITE_GOOGLE_CLIENT_ID` dans la
configuration Vite et autoriser l'origine exacte du site dans Google Cloud.
Pour Android et iOS, suivre la configuration dans `mobile/README.md`. Les ID
clients ne sont pas des secrets, mais les secrets OAuth ne doivent pas être
communiqués dans le chat ni déposés dans le dépôt. Sans configuration valide,
la connexion Google est indisponible.

Le compte Google est identifié par son sujet Google et n'est pas lié
automatiquement à un compte pseudo existant. La récupération de mot de passe
et la liaison de comptes ne sont pas encore disponibles. Les discussions ne
sont pas chiffrées de bout en bout ; actualiser la liste pour recevoir les
nouveaux messages.

## Prix de gros

L'administration et SuguBa Pro permettent au marchand de configurer jusqu'à
20 paliers par variante. Chaque seuil est unique, commence à 2 unités et ses
prix doivent rester inférieurs ou égaux aux prix des seuils précédents.
Les seuils s'appliquent à la quantité totale de cette variante dans une
commande, indépendamment des autres variantes.

Le marchand choisit entre :

- **Palier sur toutes les unités** : à partir de 10 unités à 1 800 FCFA,
  10 unités coûtent 18 000 FCFA.
- **Tranches progressives** : avec un prix de base de 2 000 FCFA et le même
  palier, les 9 premières unités restent à 2 000 FCFA et la dixième coûte
  1 800 FCFA, soit 19 800 FCFA.

L'API recalcule les prix et conserve chaque tranche dans les lignes de
commande ; les applications vérifient le total attendu au moment du checkout.

Build de production :

```powershell
cd admin
npm run build

cd ..\web
npm run build
```

## Applications Flutter

```powershell
flutter pub get --directory mobile\packages\suguba_shared
flutter pub get --directory mobile\apps\suguba_client
flutter pub get --directory mobile\apps\suguba_pro
flutter pub get --directory mobile\apps\suguba_driver
```

Application client :

```powershell
cd mobile\apps\suguba_client
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

Application professionnelle :

```powershell
cd mobile\apps\suguba_pro
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

`10.0.2.2` convient à l'émulateur Android. Pour iOS Simulator, le web ou un appareil physique, fournir une URL accessible depuis l'appareil concerné. En production, utiliser une URL HTTPS.

## Règle de disponibilité

Un produit est visible dans le catalogue public lorsque :

- le produit est publié ;
- la boutique est publiée ;
- l'abonnement est `TRIAL` ou `ACTIVE` et n'est pas expiré ;
- une boutique sous abonnement `ACTIVE` est vérifiée ;
- pendant un `TRIAL` valide, la vérification finale n'est pas requise.

Un produit publié reste conservé dans l'administration lorsqu'il est masqué par l'état de sa boutique, afin de pouvoir le réactiver ultérieurement.

## Tests et validation

Backend :

```powershell
cd backend
npm test
npm run build
```

Interfaces web :

```powershell
cd admin
npm run build

cd ..\web
npm run build
```

Flutter :

```powershell
cd mobile\apps\suguba_client
flutter analyze

cd ..\suguba_pro
flutter analyze

cd ..\..\packages\suguba_shared
flutter analyze
```

## Sécurité et fichiers locaux

Ne pas versionner :

- `backend/.env` et les secrets JWT ;
- les images uploadées dans `backend/uploads/` ;
- les dépendances, builds et caches ;
- les clés Android/iOS de production.

Les variables attendues sont documentées dans `backend/.env.example`. Pour un déploiement, utiliser un stockage objet ou un CDN persistant à la place du stockage local `uploads/`.

## Principaux endpoints

| Méthode | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | Connexion |
| `GET` | `/api/v1/auth/me` | Profil et boutiques accessibles |
| `GET` | `/api/v1/catalog/products` | Catalogue public |
| `GET` | `/api/v1/catalog/shops` | Boutiques publiques paginées |
| `GET` | `/api/v1/catalog/shops/:id` | Vitrine d'une boutique publique |
| `GET` | `/api/v1/shops` | Boutiques |
| `GET` | `/api/v1/categories` | Catégories |
| `GET` | `/api/v1/products/merchant` | Produits accessibles à l'opérateur |
| `GET` | `/api/v1/orders` | Commandes accessibles |
| `POST` | `/api/v1/uploads/images` | Upload d'images |
| `POST` | `/api/v1/admin/orders/:orderId/refunds` | Remboursement Mobile Money (ADMIN uniquement) |
| `GET` | `/api/v1/users` | Gestion utilisateurs, réservée aux admins |

## Déploiement

Avant un déploiement de production :

1. utiliser PostgreSQL persistant ;
2. définir un `JWT_SECRET` aléatoire et une expiration adaptée ;
3. configurer une `CORS_ORIGINS` stricte ;
4. fournir `PUBLIC_API_URL` avec le domaine public ;
5. migrer les images vers un stockage persistant ;
6. utiliser HTTPS ;
7. configurer une sauvegarde de la base et des médias ;
8. exécuter les tests et builds ci-dessus.


### Remboursements Mobile Money

Le endpoint d'administration accepte `productAmount`, `deliveryAmount`, `reason` et une `idempotencyKey` unique (montants en FCFA entiers). Les remboursements déjà en traitement sont réservés dans le plafond remboursable afin d'empêcher les demandes concurrentes de dépasser le montant payé. La répartition plateforme/commerçant est enregistrée avant l'appel fournisseur ; le journal comptable et les soldes sont mis à jour uniquement après confirmation du fournisseur.

**Limitation de déploiement :** les adaptateurs Orange Money, Wave et Moov Money ne sont pas encore configurés dans `PaymentsModule`. En leur absence, le endpoint refuse de démarrer un remboursement. Un résultat fournisseur incertain reste en `PROCESSING` et nécessite un rapprochement auprès du fournisseur avant toute nouvelle opération. Ne pas activer ce flux en production avant l'intégration et les tests réels de l'adaptateur.

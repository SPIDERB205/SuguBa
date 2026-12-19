# Architecture — connecteurs Mobile Money automatiques

**Décision :** architecture hybride multi-fournisseurs pour SuguBa.
**Branche de travail :** `admin/refonte-modules`.
**Statut :** architecture validée ; intégrations réelles désactivées tant que les accès marchands, secrets et environnements de test ne sont pas fournis.

Ce document complète et, pour les paiements automatiques, remplace les choix antérieurs de la section « CinetPay » du document `payment-rollout.md`. Le paiement manuel existant reste disponible comme parcours distinct de secours.

## 1. Décision fournisseur

| Moyen | Première phase | Activation |
|---|---|---|
| Orange Money Mali | Connecteur direct Orange Web Payment | Après ouverture/validation du compte marchand et réception des identifiants et paramètres sandbox |
| Wave | Connecteur direct Wave Checkout + webhooks | Après validation du compte Wave Business, de la clé API et du webhook |
| Moov Money | Port et connecteur préparés, sans appels réels | Après confirmation écrite de l'API, du contrat marchand et des identifiants Mali |
| Agrégateur | Adaptateur indépendant, évalué comme deuxième voie | Seulement après due diligence, sandbox et tests de rapprochement |

L'architecture ne doit pas dépendre d'un agrégateur unique. Les connecteurs directs sont prioritaires lorsqu'ils sont accessibles. Un agrégateur pourra couvrir un opérateur non encore accessible en direct ou servir de voie alternative après validation contractuelle et technique.

Pistes d'étude, non considérées comme partenaires approuvés :
- Kori annonce une API Mali couvrant Orange Money, Wave et Moov : https://kori.ml/en/developers
- YiriwaPay annonce une API multi-opérateurs couvrant notamment le Mali : https://yiriwapay.com/docs

Avant sélection, demander et examiner : identité juridique et agrément/autorisation applicables, contrat marchand, frais, délais et fréquence de reversement, compte de règlement, gestion des remboursements, limites, sandbox, SLA, support incident, sécurité des webhooks, export de rapprochement et traitement des litiges. Les affirmations marketing d'un agrégateur ne valent ni validation juridique ni preuve de fonctionnement.

## 2. Références techniques disponibles

### Orange Money

Orange Money Web Payment / M Payment est annoncé comme disponible au Mali. L'accès est réservé aux marchands Orange Money ayant complété le processus d'inscription/KYA auprès de l'opérateur local. Les clients valident leur achat selon le parcours OTP indiqué par Orange.

- Présentation officielle : https://developer.orange.com/apis/om-webpay/
- FAQ officielle : https://developer.orange.com/apis/om-webpay/faq
- Portail Orange Business Mali : https://www.orangemali.com/business/fr/orange-developer.html

Ne pas coder les URLs, les champs de requête ou la signature à partir d'exemples tiers : récupérer le kit technique et les identifiants du compte marchand SuguBa.

### Wave

Wave Business API propose un Checkout API, une API de rapprochement et des webhooks. L'accès nécessite un compte Wave Business et des clés API. Les clés restent strictement côté serveur ; Wave recommande notamment de protéger les clés et d'activer la signature des requêtes lorsqu'elle est disponible.

- Documentation Business : https://docs.wave.com/business
- Checkout : https://docs.wave.com/checkout
- Webhooks : https://docs.wave.com/webhook

Le retour navigateur `success_url` n'est pas une preuve de paiement. La commande est confirmée uniquement après vérification serveur du paiement et traitement idempotent de la notification (ou consultation serveur du statut canonique).

### Moov Money

Aucune documentation officielle d'API marchand Mali n'est validée dans le dépôt à cette date. Le connecteur doit rester désactivé et ne doit pas simuler de succès. Obtenir du fournisseur local les spécifications, le parcours d'autorisation client, les mécanismes de notification et les modalités sandbox avant implémentation réelle.

## 3. Architecture applicative cible

Conserver le port existant `PaymentProviderAdapter` et le `PAYMENT_ADAPTERS` NestJS. Ajouter les adaptateurs indépendants :
- `OrangeMoneyAdapter` — API directe Orange Mali ;
- `WaveAdapter` — Wave Business Checkout ;
- `MoovMoneyAdapter` — port préparé, activé seulement après accès officiel ;
- `AggregatorAdapter` — intégration d'un agrégateur sélectionné, sans faire fuiter son modèle dans le domaine SuguBa.

Le service d'orchestration doit sélectionner explicitement un fournisseur et une route (directe ou agrégateur). Ne pas basculer silencieusement vers un autre prestataire après une tentative de débit ambiguë : cela pourrait débiter le client deux fois. Le fallback n'est permis que si la première tentative n'a pas été envoyée, ou si le fournisseur confirme de façon non ambiguë qu'aucun paiement n'a été créé/encaissé. Dans tous les autres cas, garder la transaction en attente de vérification/rapprochement.

### Contrat commun

Le domaine SuguBa ne doit dépendre que des concepts communs :
- créer une session de paiement avec référence interne, montant XOF, téléphone si nécessaire, URL de retour et URL webhook ;
- recevoir un identifiant externe, une référence fournisseur, une URL de checkout et une expiration éventuelle ;
- consulter le statut canonique côté serveur ;
- vérifier l'authenticité et l'intégrité d'un webhook ;
- normaliser les événements en succès, échec définitif ou état non terminal ;
- supporter l'idempotence, les remboursements et les reversements seulement si le fournisseur les autorise et que le contrat correspondant est activé.

Les particularités (OTP, redirection, prompt USSD, tokens, signatures, statuts, frais) restent confinées dans chaque adaptateur.

## 4. Compatibilité avec le checkout multi-boutiques

Le checkout actuel crée un `OrderGroup` parent et plusieurs `Order` enfants. Le service de paiement automatique actuel est encore centré sur une commande individuelle et `PaymentTransaction` est relié à un `Order`.

Avant d'activer le paiement automatique sur un panier multi-boutiques :
1. Introduire une transaction de paiement parent rattachée à `OrderGroup`, ou une structure équivalente validée par migration.
2. Persister les allocations du paiement parent vers chaque commande enfant, avec montants XOF exacts et invariants de somme.
3. Une seule session fournisseur doit encaisser le total du groupe ; ne pas créer un débit par boutique.
4. À confirmation serveur, régler le parent et ses enfants dans une transaction Prisma atomique et sérialisable ; créer une seule fois les commissions, soldes et écritures du grand livre par boutique.
5. Gérer les remboursements au niveau de la commande enfant tout en conservant le lien vers le paiement parent et ses allocations.
6. Rejeter les montants, devises, références, clients ou groupes incohérents ; ne jamais accepter un montant fourni par le client sans le recalculer depuis la base.

La migration doit préserver les paiements historiques liés directement à `Order` et le workflow de paiement manuel existant.

## 5. Sécurité, états et comptabilité

- Secrets API et secrets de signature dans un gestionnaire de secrets ou variables d'environnement du serveur ; jamais dans Flutter, web, admin, logs ou dépôt Git.
- HTTPS obligatoire ; vérification de signature sur le corps brut avant parsing ; horodatage/anti-rejeu si le fournisseur le prévoit.
- Webhooks dédupliqués par identifiant fournisseur ; même identifiant avec payload différent = rejet et alerte.
- Webhook = signal authentifié, mais vérifier le statut canonique par API serveur lorsque le fournisseur le permet.
- Contrôler montant, devise XOF, référence interne, fournisseur, transaction, groupe et état avant règlement.
- Machine d'états explicite : `PENDING`, `PROCESSING`, `PAID`, `FAILED`, `CANCELLED`, `EXPIRED`, `REQUIRES_RECONCILIATION` (les états doivent être alignés sur les enums Prisma existants avant migration).
- Les timeouts/réponses ambiguës ne sont jamais transformés automatiquement en échec.
- Le traitement du webhook et le règlement comptable sont atomiques et idempotents.
- Les frais fournisseur sont persistés séparément et rapprochés ; le ledger doit rester équilibré.
- Le workflow manuel reste séparé, traçable et disponible si un connecteur est indisponible. Il ne doit pas être utilisé pour marquer automatiquement une transaction en échec.

## 6. Découpage d'implémentation

### Étape A — socle commun et paiement parent
- Revalider le schéma `PaymentTransaction`, `PaymentWebhookEvent`, `OrderGroup` et les allocations.
- Concevoir la migration parent/allocations sans casser les paiements historiques.
- Étendre l'orchestrateur pour prendre un `Order` ou un `OrderGroup`.
- Ajouter les tests de concurrence, idempotence, mauvais montant/devise, doublons webhook, timeout ambigu et équilibre comptable.
- Ajouter une configuration fournisseur/route avec activation explicite par environnement.

### Étape B — Orange Money direct et Wave direct
- Implémenter les appels réels uniquement à partir des kits officiels reçus.
- Ajouter mocks et tests contractuels sans secrets.
- Tester en sandbox : initiation, annulation/expiration, paiement, webhook dupliqué, signature invalide, statut vérifié, rapprochement et remboursement si supporté.
- Laisser chaque connecteur désactivé par défaut jusqu'à validation de bout en bout.

### Étape C — Moov Money
- Obtenir le dossier API marchand Mali.
- Implémenter et tester l'adaptateur sur le même contrat.
- Ne pas inventer d'endpoint ou de format de signature en attendant la documentation.

### Étape D — agrégateur et bascule contrôlée
- Comparer les agrégateurs sur critères juridiques, frais, reversements, sandbox, support et rapprochement.
- Implémenter l'adaptateur retenu sans coupler le domaine à sa terminologie.
- Définir des règles de routage explicites et auditées. Pas de retry vers un autre prestataire après un résultat ambigu.

### Étape E — activation progressive
- Feature flags séparés par fournisseur, environnement et plateforme.
- Pilote avec petits montants et comptes de test.
- Surveillance des transactions non rapprochées, taux d'échec, latence webhook et écarts de settlement.
- Procédure opérateur pour suspendre un connecteur sans bloquer les autres moyens de paiement.

## 7. Éléments nécessaires avant les tests réels

À fournir par SuguBa / les opérateurs :
- Orange : statut de compte marchand Web Payment Mali, documentation/kit technique spécifique au compte, identifiants sandbox et règles de production.
- Wave : compte Wave Business, accès Developer Portal, clé sandbox, secret de signature webhook si activé, événements disponibles et compte de règlement.
- Moov : contrat marchand et documentation officielle API Mali, sandbox, identifiants et procédure de validation.
- Agrégateur : shortlist et dossier de conformité, contrat, documentation, sandbox, barème et modalités de règlement.

**Règle de livraison :** aucun connecteur ne sera déclaré « automatique opérationnel » tant qu'un paiement sandbox complet n'a pas été initié, confirmé côté serveur, comptabilisé une seule fois et rapproché. Aucun paiement réel ne sera déclenché sans validation explicite de SuguBa et sans accès marchand officiel.

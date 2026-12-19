# Procédure opérationnelle — paiement à la livraison (COD)

Cette procédure décrit le traitement des espèces collectées par un livreur pour une commande payée à la livraison. Les montants sont exprimés en FCFA (XOF).

## Règles métier

- Les commandes mono-boutique (`POST /orders`) et les paniers multi-boutiques (`POST /orders/checkout`) acceptent le COD.
- Une collecte est créée lors de l'affectation d'un livreur à une commande COD.
- Chaque commande enfant possède sa propre collecte, même dans un panier multi-boutiques.
- Le livreur déclare le montant réellement encaissé. Il ne peut ni modifier le montant attendu ni vérifier sa propre collecte.
- Une déclaration partielle ne rend pas la commande payée et ne déclenche aucun versement commerçant.
- Seul un administrateur peut traiter les écarts, vérifier une collecte et enregistrer la remise physique des espèces à SuguBa.
- La commande devient payée uniquement après remise complète et enregistrée des espèces.
- La vérification place les parts commerçant et plateforme en attente. La remise transfère la part commerçant vers son solde disponible et reconnaît la part plateforme.
- Une collecte déclarée, partielle, litigieuse, vérifiée ou remise ne peut pas être réaffectée à un autre livreur par le flux normal.
- L'annulation d'une commande non payée et le retrait d'un livreur annulent sa collecte encore `PENDING` ; les collectes déjà déclarées ne sont pas effacées.

## Cycle de traitement

| Étape | Acteur | Action / endpoint | Résultat attendu |
|---|---|---|---|
| Création | Client | `POST /orders` (mono-boutique) ou `POST /orders/checkout` (multi-boutiques) avec `paymentMethod: CASH_ON_DELIVERY` | Commande créée impayée ; aucun paiement Mobile Money simulé |
| Affectation | Gestionnaire autorisé de la boutique | Affecter un livreur via le flux de gestion des commandes | Collecte créée en `PENDING`, montant attendu égal au total de la commande |
| Encaissement | Livreur affecté | `POST /delivery/orders/:orderId/cash-collection/declaration` avec `amount` et éventuellement `note` | `DECLARED` si montant complet, `PARTIAL` si montant inférieur |
| Régularisation | Administrateur | `POST /delivery/orders/cash-collections/:id/adjustments` avec `amount`, `reason`, éventuellement `reference` | Historique de régularisation ; retour à `DECLARED` lorsque le total atteint exactement le montant attendu |
| Litige | Administrateur | `POST /delivery/orders/cash-collections/:id/dispute` avec `reason` | Collecte en `DISPUTED`, traitement de vérification suspendu |
| Vérification | Administrateur | `POST /delivery/orders/cash-collections/:id/verify` | Contrôle des montants et de la répartition ; collecte `VERIFIED`, commission `HELD` |
| Remise physique | Administrateur recevant les espèces | `POST /delivery/orders/cash-collections/:id/remittance` avec `amount` et éventuellement `reference` | Collecte `REMITTED`, commande payée, commission `EARNED`, part commerçant disponible |

## Consultation administrative

- Liste paginée : `GET /delivery/orders/cash-collections`
- Filtres disponibles : `status`, `driverId`, `from`, `to`, `page`, `limit`, `search`.
- Détail, régularisations, écritures et notes d'audit : `GET /delivery/orders/cash-collections/:id`.\n- Ajouter une note de suivi : `POST /delivery/orders/cash-collections/:id/review-notes` avec `action` (`ACKNOWLEDGED`, `INVESTIGATION_OPENED` ou `RESOLVED`) et `note` (5 à 500 caractères).\n- Les notes sont enregistrées dans `OrderAudit` sous `COD_RECONCILIATION_NOTE`, avec l'identifiant de collecte, le statut au moment de la note, l'action, l'auteur et la date. Elles sont append-only et ne changent aucune écriture comptable. `RESOLVED` est refusé tant que la collecte reste `PENDING`, `PARTIAL` ou `DISPUTED`.
- Les routes sont protégées par authentification et contrôle du rôle administrateur dans le service.

## Contrôles avant vérification

L'administrateur doit confirmer :

1. La commande est bien en paiement à la livraison, livrée et encore impayée.
2. Le montant déclaré, le montant attendu et le total de commande concordent.
3. Les valeurs financières sont des montants entiers FCFA sûrs et non négatifs.
4. La remise éventuelle a été enregistrée dans l'historique des ajustements.
5. La somme des parts commerçant et plateforme est exactement égale au montant encaissé.

Toute incohérence bloque la vérification. Ne pas corriger directement les soldes ou les lignes du journal en base.

## Contrôles avant remise

- La collecte doit être `VERIFIED`.
- La commission doit être `HELD`.
- Le montant remis doit être égal au montant attendu.
- Le livreur doit avoir déclaré le montant complet.
- La commande doit toujours être livrée et impayée.
- La remise physique doit être constatée avant d'appeler l'endpoint de remise.

## Traitement des exceptions

- **Montant partiel :** enregistrer chaque complément avec une justification. Ne pas vérifier tant que le total attendu n'est pas atteint.
- **Écart contesté :** placer la collecte en litige et conserver le motif. Documenter l'investigation et la prise en compte via les notes d'audit. La clôture du suivi ne peut intervenir qu'après régularisation ; elle ne corrige jamais automatiquement le grand livre.
- **Commande annulée avant encaissement :** la collecte `PENDING` est annulée avec la commande ; une collecte déjà déclarée doit être examinée et n'est pas réinitialisée.
- **Commande modifiée ou déjà payée :** ne pas forcer l'opération ; recharger la fiche et faire examiner l'écart.
- **Double clic / nouvelle tentative :** les transitions sont conditionnelles et exécutées dans des transactions sérialisables. Une opération déjà réalisée doit être consultée, pas rejouée manuellement.
- **Échec technique :** vérifier le statut de la collecte, le journal et l'historique avant toute nouvelle tentative.

## Recette minimale avant mise en production

- Une commande COD mono-boutique avec déclaration complète, vérification et remise.
- Un panier multi-boutiques avec deux commandes enfants et deux collectes distinctes.
- Une déclaration partielle suivie de plusieurs ajustements jusqu'au montant exact.
- Un litige sur déclaration partielle et sa résolution documentée.
- Une tentative de réaffectation après déclaration.
- Une double tentative de vérification et de remise.
- Une tentative de remise avec montant incorrect ou commande non livrée.
- La vérification des soldes commerçant et des écritures du journal après chaque scénario.

## Limites connues

- Les contrôles automatisés CI valident les tests et analyses du dépôt, mais ne remplacent pas une recette d'intégration sur une base PostgreSQL de test avec migrations appliquées.
- L'interface d'administration dédiée aux collectes et au rapprochement COD est disponible ; elle expose le suivi, les régularisations, les écritures liées et l'historique des notes d'audit.
- Le remboursement COD est distinct de `PaymentRefund` Mobile Money. L'endpoint administrateur `POST /admin/orders/:orderId/cod-refunds` exige une commande COD livrée, intégralement remise (`CashCollection.REMITTED`), un motif, une référence justificative et une clé d'idempotence. Le remboursement peut être partiel ou total ; la part commerçant est débitée du disponible puis portée en dette si nécessaire, la part plateforme réduit le produit de commission, et le journal enregistre la sortie de caisse (`CASH_BANK`). Le traitement est atomique et sérialisable. Le remboursement physique au client doit être effectué et contrôlé par l'équipe financière avant d'enregistrer cette confirmation.
- Ce flux couvre la collecte et la remise COD ; l'intégration des opérateurs Mobile Money dépend toujours des documentations et accès API fournisseurs.

## Remboursement manuel COD

Endpoint réservé à ADMIN / super-admin :

`POST /admin/orders/:orderId/cod-refunds`

Corps attendu :
- `productAmount` et `deliveryAmount` en FCFA entiers ;
- `reason` (5 à 500 caractères) ;
- `reference` justificative (4 à 120 caractères) ;
- `idempotencyKey` unique (12 à 120 caractères).

Conditions : commande COD livrée, remise de caisse confirmée et commande payée. Les remboursements cumulés ne peuvent dépasser ni l'assiette produits, ni les frais de livraison, ni le total encaissé. La ressource `CodRefund` et ses écritures `REFUND` restent séparées de `PaymentRefund` et des transactions Mobile Money. Une clé déjà utilisée avec les mêmes montants et la même référence retourne l'opération existante ; toute réutilisation incohérente est rejetée.

La référence saisie constitue une preuve de rapprochement administratif, pas une preuve automatique de transfert bancaire ou mobile : le justificatif doit être contrôlé hors système avant confirmation.

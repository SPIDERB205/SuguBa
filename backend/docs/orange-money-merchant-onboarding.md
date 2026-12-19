# Orange Money Mali — dossier d'intégration directe SuguBa

**Branche de travail :** `admin/refonte-modules`
**Fournisseur :** Orange Money Mali — Web Payment / M Payment
**État :** préparation technique ; connecteur non activé et aucun paiement réel possible à ce stade.

## 1. Ce qui est confirmé publiquement

La documentation officielle Orange Developer confirme que :

- Orange Money Web Payment est disponible au Mali.
- Le service est destiné aux marchands Orange Money inscrits et conformes aux exigences KYA.
- Le marchand doit souscrire auprès de l'opérateur local et obtenir l'accès au service.
- Le client doit disposer d'un compte Orange Money et valide le paiement à l'aide d'un mot de passe temporaire obtenu via le parcours USSD Orange.
- Les API peuvent être testées avant le lancement commercial ; les détails de souscription et d'accès sont communiqués au marchand.

Références officielles :
- Présentation : https://developer.orange.com/apis/om-webpay/
- FAQ : https://developer.orange.com/apis/om-webpay/faq
- Demande d'accès : https://developer.orange.com/products/payment/apply-orange-money/
- Portail Orange Business Mali : https://www.orangemali.com/business/fr/orange-developer.html

Ces pages ne remplacent pas le kit technique et les paramètres remis au compte marchand SuguBa.

## 2. Dossier à obtenir auprès d'Orange Mali

Avant de coder le protocole HTTP réel, obtenir et conserver dans un espace sécurisé :

### Accès marchand et environnement
- Confirmation écrite que le compte SuguBa est autorisé à utiliser Orange Money Web Payment au Mali.
- Contrat / conditions commerciales et barème des frais.
- Identifiant marchand et identifiants techniques sandbox.
- URL(s) officielles sandbox et production, avec confirmation des différences entre environnements.
- Procédure de demande d'activation production après recette.

### Documentation d'API
- Guide d'intégration spécifique au service et au pays.
- Spécification OpenAPI / Swagger ou collection Postman officielle.
- Opérations de création de paiement : méthode HTTP, URL, en-têtes, schéma JSON, champs obligatoires et réponses.
- Mécanisme d'authentification exact, durée de validité des jetons éventuels et procédure de renouvellement.
- Référence interne à transmettre à Orange et règles d'idempotence.
- URL de retour navigateur et mécanisme de notification serveur-à-serveur.
- Format exact des notifications : en-têtes, signature, horodatage, identifiant d'événement et règles de rejeu.
- Opération officielle de consultation du statut canonique d'un paiement.
- Statuts possibles, transitions, erreurs définitives et états temporaires.
- Délais d'expiration, règles de retry et politique de notification.
- API de remboursement et conditions d'éligibilité, si disponibles.
- Limites de montant, devise, frais et délais de règlement applicables au Mali.

### Jeu de test
- Comptes / numéros sandbox autorisés et scénarios OTP de test.
- Paiement accepté, refusé, expiré et annulé.
- Notification valide, signature invalide, notification dupliquée et notification retardée.
- Transaction dont le résultat reste inconnu après un timeout.
- Paiement et remboursement, si le remboursement est disponible en sandbox.

Ne jamais envoyer de secret de production dans un ticket, un dépôt Git, un fichier partagé non sécurisé ou une conversation.

## 3. Contrat d'intégration dans SuguBa

Le connecteur sera un adaptateur isolé implémentant le port commun `PaymentProviderAdapter`.

Responsabilités de `OrangeMoneyAdapter` :
1. Créer une demande de paiement avec l'identifiant interne SuguBa, le montant XOF et la référence de commande ou de checkout.
2. Transmettre une référence idempotente stable pour empêcher la création de plusieurs débits lors d'un retry.
3. Normaliser la réponse Orange en référence fournisseur et données de continuation du parcours client, selon le protocole officiel.
4. Authentifier la notification sur le corps HTTP brut, selon la spécification officielle reçue.
5. Vérifier le statut canonique côté serveur avec l'API officielle lorsque celle-ci le permet ; ne jamais se fier au seul retour navigateur.
6. Normaliser les événements vers le service de règlement SuguBa uniquement après authentification et contrôles de cohérence.
7. Préserver les états ambigus pour rapprochement ; un timeout ne doit pas être converti en échec définitif.
8. Ne jamais déclencher un second fournisseur automatiquement après une tentative Orange au résultat ambigu.

Le service de règlement existant prend déjà en charge une transaction parent liée à un `OrderGroup`, ses allocations par boutique et le règlement atomique. Le connecteur devra transmettre le montant total du checkout parent ; il ne devra pas créer un paiement par boutique.

## 4. Configuration et activation

Aucune variable d'environnement spécifique au protocole Orange n'est définie ici : leurs noms et leur sens doivent être alignés sur les vrais champs du kit officiel, pas devinés.

Règles impératives :
- secrets uniquement côté backend, dans le gestionnaire de secrets ou l'environnement serveur ;
- séparation stricte sandbox / production ;
- activation désactivée par défaut ;
- validation au démarrage des paramètres requis pour l'environnement choisi ;
- refus de démarrer le connecteur si une configuration obligatoire est manquante ou incohérente ;
- aucune clé, signature, OTP ou donnée sensible dans les logs ;
- webhook HTTPS, corps brut préservé, validation anti-rejeu si prévue par Orange ;
- aucune activation de production avant validation explicite de SuguBa.

Le paiement manuel Orange Money reste un parcours distinct et ne doit pas être modifié par l'ajout du connecteur automatique.

## 5. Recette obligatoire avant activation

La recette sandbox devra démontrer au minimum :

| Scénario | Résultat attendu |
|---|---|
| Création d'un paiement individuel | Une seule transaction SuguBa et une référence Orange |
| Paiement d'un checkout multi-boutiques | Un seul débit parent, allocations exactes aux commandes enfants |
| Paiement confirmé | Vérification serveur, règlement et ledger atomiques |
| Même requête idempotente répétée | Même transaction, aucun second débit |
| Signature de notification invalide | Notification rejetée, aucune commande confirmée |
| Notification dupliquée | Aucun double règlement |
| Montant ou devise incorrects | Rejet et alerte |
| Paiement refusé / expiré | État final uniquement après preuve fiable du fournisseur |
| Timeout après envoi | État à vérifier / rapprocher, aucun nouveau débit automatique |
| Retour navigateur « succès » sans confirmation serveur | Commande non payée |
| Rapprochement | Référence, montant, statut et frais concordants |

Le connecteur ne sera déclaré opérationnel qu'après réussite de ces tests, vérification du rapprochement et revue des écritures comptables.

## 6. Informations à fournir pour démarrer l'implémentation réelle

Le dossier peut être transmis sous forme de PDF, ZIP, Swagger/OpenAPI, collection Postman ou extraits officiels expurgés des secrets. Il doit contenir :
- documentation technique Orange Money Web Payment Mali ;
- identifiants sandbox (à configurer dans un canal de secrets, pas dans Git) ;
- URL sandbox et exemples de requêtes/réponses ;
- documentation webhook et statut ;
- scénarios de test et numéros sandbox.

Tant que ces éléments ne sont pas disponibles, le code ne doit pas simuler l'API Orange ni exposer un bouton de paiement automatique comme fonctionnel.

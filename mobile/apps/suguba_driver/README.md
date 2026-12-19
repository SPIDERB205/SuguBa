# SuguBa Livreur

Application Flutter séparée pour les comptes `DRIVER`. Elle réutilise `suguba_shared` pour le client HTTP et le stockage sécurisé du JWT, sans dépendre d'une boutique.

Fonctions : connexion téléphone/mot de passe, contrôle du rôle via `GET /auth/me`, consultation `GET /drivers/me/documents`, dépôt `POST /drivers/me/documents`, suivi des statuts et motifs. Un nouveau dépôt après refus conserve l'historique précédent côté serveur.

Formats PDF/JPG/PNG, limite 10 Mo.

La couche Dart est ajoutée ici. Générer les plateformes natives Android/iOS depuis ce dossier avant le lancement :

```powershell
cd mobile\apps\suguba_driver
flutter create --platforms=android,ios .
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

## Navigation vers le client

Les commandes affectées au livreur exposent l’adresse de livraison, le quartier et, si le client l’a fourni, le point GPS. Dans le détail d’une livraison, le bouton **Naviguer vers le client** ouvre Google Maps ou une application compatible en mode voiture. Les anciennes commandes sans destination continuent d’être consultables, mais ne proposent pas de navigation.

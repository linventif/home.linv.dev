# Tout ce que fait Maison

Appli de la maison, pour une famille ou une colocation, pensée pour le téléphone (appli Android, ou PWA
ailleurs). L'accueil est la maison en coupe : chaque pièce est une partie de l'appli et dit ce qui s'y passe.

- **Une maison à votre image** : l'admin choisit les pièces, leur ordre, le toit
  et l'icône de l'appli pour tout le monde. Pas de voiture, pas de garage ; un portail, un potager ou une piscine
  connectés apparaissent dehors. Le décor suit la saison et l'heure. On touche une pièce pour y
  entrer, on passe à la suivante en glissant le doigt, et la flèche en haut à gauche (ou le geste retour) ramène à
  la maison.
- **Salon** : la conversation de la maison, avec les nouvelles (courses faites, voiture prise…).
- **Boîte aux lettres** : au même endroit, tout ce qui attend une réponse de ta part.
- **Personnages et icônes** : chacun choisit sa tête (ou sa photo), ses couleurs et l'icône de l'appli, qui suit
  sinon les saisons, Halloween et Noël.

- **Voitures** : qui a pris quelle voiture, retour prévu, réservations avec détection des conflits,
  kilométrage, motorisation électrique ou thermique et photo de chaque voiture. Au retour :
  « À charger », « En charge » ou pourcentage de batterie pour une électrique ; plein fait ou niveau
  de carburant restant pour une thermique. Une voiture électrique garée se branche et se débranche d'un bouton :
  la prise et le câble se voient dans le garage, et la charge s'arrête quand la voiture part. Une réservation se
  modifie (dates, motif), ainsi que l'heure de retour d'un trajet en cours, avec les mêmes règles de conflit. Motif obligatoire à la prise et à la réservation, priorité
  par motif réglable par l'admin, case « Transports en commun impossibles » et résolution automatique
  des conflits. Les personnes dont la réservation est remplacée sont averties dans l'appli et par push
  si activé. Le dernier état et l'historique restent consultables.
- **Agenda commun** : les emplois du temps de chacun (récurrences, événements privés « Occupé »),
  import des agendas externes (lien ICS Google / Outlook / Pronote…) et abonnement ICS pour voir l'agenda
  de la maison dans le calendrier du téléphone. Un clic ouvre les détails d'un événement ou d'une
  réservation de voiture (motif, priorité, transports, notes…). Horaires par quarts d'heure.
- **Liste de courses partagée** : ajout rapide (« 2 lait »), rayon deviné d'après l'historique, suggestions,
  cases à cocher en magasin, synchro en direct.
- **Tâches récurrentes** : tâches dues sur l'accueil, validation en un geste, auteur de la dernière
  validation et annulation en cas d'erreur. Fréquence en jours, semaines ou mois, heure et responsable
  facultatifs, mise en pause et historique. Le bouton **J'ai fait…** permet aussi de noter une action
  spontanée (poubelles, lave-vaisselle, balade du chien…), sans créer de tâche récurrente. Le journal
  commun réunit les actions spontanées et les tâches cochées, avec auteur et heure. Accès par
  **À faire → Tâches → Journal**.
- **Règles de la maison** : règles partagées classées par thème dans **Infos → Règles**. La règle
  « Se garer systématiquement en marche arrière » est ajoutée au départ ; les règles des voitures
  sont rappelées au retour, sans case de confirmation supplémentaire.
- **Notes communes** : notes libres et listes à cocher, épinglables sur l'accueil.
- **Partage** : textes, liens et photos à se passer (bouton « Copier », Ctrl+V d'une image, photos réduites
  avant l'envoi).
- **Soucis** : « cuisine pas rangée », « plus de PQ », pannes… avec statut, assignation, commentaires.
- **Maison connectée** : capteurs de la piscine via l'API du sous-module [`modules/iot`](../modules/iot)
  (firmware ESP32 dans [`modules/auto-pool-pump`](../modules/auto-pool-pump)), et appareils enregistrés dans
  l'admin (clé par appareil, état publié, actions déclenchées depuis l'appli).
- **Placards** : ce qu'on a déjà (frigo, congélateur, placards…), dates de péremption, stock bas,
  ajout aux courses en un tap, rangement automatique à la fin des courses.
- **Codes** : liens utiles, codes, wifi, mots de passe communs ; secrets chiffrés, éléments « forts »
  lisibles seulement après empreinte.
- **Connexion** : identifiant + mot de passe, passkey (empreinte / code du téléphone) ; code par e-mail en
  option si un SMTP est configuré. Les comptes sont créés par l'admin (Réglages → Membres).
- **Profil** : photo personnelle, redimensionnée et recadrée sur le téléphone avant l'envoi.
- **Notifications** : actives d'office dans l'appli Android, Web Push activable dans Profil ailleurs, avec choix par événement et bouton de test :
  signalements, réservations de voiture en conflit, retour en retard de 10 min, rappel d'agenda 30 min
  avant et début des courses.
- **Groupes** : *famille* (accès à tout) et *étendu* (entourage : seulement les sections cochées dans
  Réglages → Membres, et les éléments du coffre partagés avec lui).
- **Sauvegardes chiffrées** : chaque nuit avec [Plakar](https://plakar.io), à activer en un bouton (voir
  [Sauvegardes](backups.md)).
- **API** REST + jetons d'API personnels (`Authorization: Bearer hub_…`) pour la domotique et les scripts.

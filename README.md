# home.linv.dev — hub familial

Appli de gestion de la maison, pensée pour le téléphone (appli Android, ou PWA ailleurs) avec un tableau de
bord admin / debug pour PC.

- **Voitures** : qui a pris quelle voiture, retour prévu, réservations avec détection des conflits,
  kilométrage, motorisation électrique ou thermique et photo de chaque voiture. Au retour :
  « À charger », « En charge » ou pourcentage de batterie pour une électrique ; plein fait ou niveau
  de carburant restant pour une thermique. Motif obligatoire à la prise et à la réservation, priorité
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
  **Plus → Tâches → Journal**, ou directement depuis l'accueil.
- **Règles de la maison** : règles partagées classées par thème dans **Plus → Règles**. La règle
  « Se garer systématiquement en marche arrière » est ajoutée au départ ; les règles des voitures
  sont rappelées au retour, sans case de confirmation supplémentaire.
- **Notes communes** : notes libres et listes à cocher, épinglables sur l'accueil.
- **Partage** : textes, liens et photos à se passer (bouton « Copier », Ctrl+V d'une image, photos réduites
  avant l'envoi).
- **Signalements** : « cuisine pas rangée », « plus de PQ », pannes… avec statut, assignation, commentaires.
- **Maison connectée** : capteurs de la piscine via l'API du sous-module [`modules/iot`](modules/iot)
  (firmware ESP32 dans [`modules/auto-pool-pump`](modules/auto-pool-pump)), et appareils enregistrés dans
  l'admin (clé par appareil, état publié, actions déclenchées depuis l'appli).
- **Inventaire** : ce qu'on a déjà (frigo, congélateur, placards…), dates de péremption, stock bas,
  ajout aux courses en un tap, rangement automatique à la fin des courses.
- **Coffre** : liens utiles, codes, wifi, mots de passe communs ; secrets chiffrés, éléments « forts »
  lisibles seulement après empreinte.
- **Connexion** : identifiant + mot de passe, passkey (empreinte / code du téléphone) ; code par e-mail en
  option si un SMTP est configuré. Les comptes sont créés par l'admin (Admin → Membres).
- **Profil** : photo personnelle, redimensionnée et recadrée sur le téléphone avant l'envoi.
- **Notifications** : actives d'office dans l'appli Android, Web Push activable dans Profil ailleurs, avec choix par événement et bouton de test :
  signalements, réservations de voiture en conflit, retour en retard de 10 min, rappel d'agenda 30 min
  avant et début des courses.
- **Groupes** : *famille* (accès à tout) et *étendu* (entourage : seulement les sections cochées dans
  Admin → Réglages, et les éléments du coffre partagés avec lui).
- **API** REST + jetons d'API personnels (`Authorization: Bearer hub_…`) pour la domotique et les scripts.

## Architecture

```text
frontend/   React 19 + TypeScript, Tailwind CSS 4, daisyUI 5, TanStack Query, PWA (vite-plugin-pwa)
android/    Appli Android (Kotlin) : affiche la webapp, notifications et mises à jour natives
backend/    Rust : axum, sqlx + SQLite (fichier local, migrations embarquées), webauthn-rs, lettre
modules/    sous-modules git : iot (API capteurs + site), auto-pool-pump (firmware ESP32 de la pompe)
infra/      Terraform : déploiement dans un LXC sur Proxmox (pve-colloc) + tunnel Cloudflare
```

Une seule image Docker : le binaire Rust sert l'API sous `/api` et la webapp compilée pour tout le reste.
La base est un fichier SQLite (`/data/home.db` dans le conteneur).

## Développement

```bash
git clone --recurse-submodules https://github.com/linventif/home.linv.dev.git
cd home.linv.dev

# API (http://127.0.0.1:8080) — crée data/home.db et l'admin au premier lancement
cd backend
ADMIN_USERNAME=moi ADMIN_PASSWORD=motdepasse123 cargo run

# Webapp (http://localhost:5173, /api relayé vers le backend)
cd frontend
bun install
bun run dev
```

En dev, `PUBLIC_URL` vaut `http://localhost:5173` par défaut : les passkeys marchent sur
`localhost`.

Appli Android sur le hub local, avec un téléphone ou un émulateur branché (JDK 21 et SDK Android) :

```bash
cd frontend && bun run build && cd ../backend && PUBLIC_URL=http://localhost:8080 cargo run   # sert aussi la webapp
adb reverse tcp:8080 tcp:8080
cd ../android && ./gradlew :app:installDebug -PhubUrl=http://localhost:8080
```

Tests : `cargo test` (backend), `bun run test` (horaires de l'agenda) et `bun run build` (typage + build du front).

Toutes les variables d'environnement sont décrites dans [`.env.example`](.env.example).

## API

Toutes les routes sont sous `/api` et répondent en JSON (`{"error": "…"}` en cas d'erreur). Authentification
par cookie de session (webapp) ou par jeton d'API (`Authorization: Bearer hub_…`, créé dans Profil → Jetons
d'API).

| Domaine        | Routes principales                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| Connexion      | `POST /auth/password` (`{login, password}`), `POST /auth/email/request` + `/auth/email/verify` (si SMTP), `POST /auth/passkey/start` + `/finish`, `GET /auth/me` |
| Compte         | `PATCH /account`, `POST /account/password`, `/account/passkeys`, `/account/sessions`, `/account/tokens`            |
| Photos         | `POST/DELETE /account/avatar`, `GET /users/{id}/avatar`, `GET/POST/DELETE /cars/{id}/photo` (multipart JPEG `file`, 5 Mo max) |
| Notifications  | `GET /push/key`, `POST /push/subscribe`, `/push/unsubscribe`, `/push/test`, `GET/PUT /push/prefs` |
| Accueil        | `GET /dashboard`, `GET /activity`, `GET /users`                                                                     |
| Voitures       | `GET/POST /cars`, `POST /cars/{id}/take`, `POST /cars/{id}/reserve`, `POST /trips/{id}/start`, `/return`, `/cancel`, `GET /trips?from&to` |
| Agenda         | `GET /events?from&to[&user_id]`, `POST/PATCH/DELETE /events`, `/calendar/feeds`, `GET /calendar/ics/{token}.ics`    |
| Notes          | `GET/POST /notes`, `PATCH/DELETE /notes/{id}`                                                                       |
| Tâches         | `GET/POST /chores`, `GET/PATCH/DELETE /chores/{id}`, `POST /chores/{id}/complete`, `/undo`, `GET /chores/{id}/history` |
| Journal quotidien | `GET /chores/journal[?day=AAAA-MM-JJ]`, `POST /chores/journal`, `DELETE /chores/journal/{id}`                      |
| Règles         | `GET/POST /rules[?category]`, `GET/PATCH/DELETE /rules/{id}`                                                         |
| Signalements   | `GET/POST /issues`, `PATCH/DELETE /issues/{id}`, `POST /issues/{id}/comments`, `POST /issues/{id}/photos` (multipart `file`), `GET/DELETE /issues/photos/{id}` |
| Inventaire     | `GET/POST /inventory`, `PATCH/DELETE /inventory/{id}` (`adjust` : ±n), `POST /inventory/{id}/to-shopping` |
| Coffre         | `GET/POST /vault`, `PATCH/DELETE /vault/{id}`, `GET /vault/{id}/secret` (vérification récente) ; `POST /auth/verify/start` + `/finish` |
| Courses        | `GET/POST /shopping`, `PATCH/DELETE /shopping/{id}`, `POST /shopping/clear`, `GET /shopping/suggestions`            |
| Partage        | `GET/POST /clips` (texte), `POST /clips/upload` (multipart `file` + `text`), `GET /clips/{id}/file`, `PATCH/DELETE /clips/{id}` |
| Appareils      | `GET /devices`, `POST /devices/{id}/actions/{key}`, `GET /devices/{id}/commands`, `GET /devices/{id}/history` ; admin : `/admin/devices` |
| Maison         | `GET /home`, `GET /home/pool/history?hours=24`                                                                      |
| Admin          | `/admin/overview`, `/admin/users`, `/admin/sessions`, `/admin/requests`, `/admin/outbox`, `/admin/activity`, `/admin/settings`, `GET /admin/backup` |
| Santé          | `GET /health`                                                                                                       |

Exemple (domotique) : savoir si la Clio est dispo.

```bash
curl -s -H "Authorization: Bearer $HUB_TOKEN" https://home.linv.dev/api/cars | jq '.[] | {name, sortie: (.current != null)}'
```

La création et la modification d'une voiture acceptent `is_electric` (booléen, `false` par défaut).
Le retour d'un trajet exige l'état de batterie ou de carburant correspondant :

- Électrique : `charge_status` vaut `needs_charge`, `charging` ou `level`. Seul `level` exige
  `battery_percent`, un entier de 0 à 100.
- Thermique : `fuel_full` vaut `true` si le plein a été fait, sinon `false` avec `fuel_percent`,
  un entier de 0 à 100.

Les champs de l'autre motorisation restent absents ou `null`. Les anciens trajets conservent leurs
informations sans inventer de niveau de batterie ou de carburant.

La prise et la réservation d'une voiture exigent un `reason_id` parmi `GET /car-reasons`.
Avec le motif `other`, `reason` précise le motif libre (160 caractères maximum).
`public_transport_impossible` indique l'absence de solution en transports en commun. La priorité est
calculée par le serveur d'après le motif ; l'admin la règle dans **Voitures → Motifs et priorités**.

Une demande remplace les réservations concurrentes uniquement si elle les surpasse toutes : priorité
haute, normale, puis faible ; à priorité égale, impossibilité de transports en commun ; à égalité
complète, réservation existante conservée. Un trajet déjà en cours reste protégé. Une demande refusée
renvoie HTTP 409 avec l'explication, sans modifier les réservations existantes. `force` ne permet plus
de contourner cette règle.

Les réservations remplacées conservent leur motif d'annulation et le lien vers la réservation retenue.
`GET /trips/{id}` expose leur fiche, y compris après annulation. Les notifications personnelles sont
conservées via `GET /car-notifications` et acquittées par `POST /car-notifications/{id}/read`, même
quand le téléphone n'est pas abonné au Web Push. Le flux ICS inclut aussi motif, priorité et notes.

Les tâches utilisent les dates du fuseau de la maison (`TZ_NAME`, Europe/Paris par défaut).
`GET /chores` renvoie `{today, chores}`. La fréquence vaut `daily`, `weekly` ou `monthly`, avec
`interval` de 1 à 365 et une date d'ancrage `start_date`. `due_time` est un repère facultatif, sans
notification automatique ; `assigned_to` peut rester vide pour une tâche commune.

La validation envoie `{due_date: next_due}` et avance à la première échéance après aujourd'hui,
sans accumuler toutes les répétitions manquées. Le calendrier reste ancré : une tâche mensuelle du
31 janvier revient au dernier jour de février puis au 31 mars. Un double clic n'avance jamais deux fois.
`/undo` accepte `{completion_id}` pour annuler la dernière validation, le jour même, par son auteur ou
un admin, tant que le calendrier n'a pas été modifié. L'historique des autres validations reste conservé.
Les accès `chores` et `rules` se règlent séparément pour le groupe étendu dans Admin → Réglages.

Le journal utilise le jour et le fuseau de la maison. `GET /chores/journal` renvoie
`{today, day, timezone, entries}` ; `day` permet de consulter une autre journée. Une action spontanée
s'enregistre avec `{title, request_id}`. L'acteur et l'heure sont fixés par le serveur. Le client
conserve la même clé `request_id` lorsqu'il réessaie un envoi : cette clé évite les doublons réseau,
tout en autorisant plusieurs actions volontaires identiques dans la journée.

Une tâche cochée alimente automatiquement le même journal. Son annulation retire aussi son entrée ;
les actions spontanées s'annulent par `DELETE /chores/journal/{id}`. L'annulation est limitée au jour
courant et à l'auteur ou un admin. Les actions effectuées restent dans le journal si la tâche
récurrente est renommée ou supprimée, avec le libellé enregistré au moment de la validation.

## Appareils connectés

Un admin enregistre l'appareil dans **Admin → Appareils** (nom, type, actions possibles avec données JSON
facultatives) : le hub génère une clé `dev_…` affichée une seule fois, avec des exemples curl et ESP32.
L'appareil appelle ensuite régulièrement (10 à 30 s) :

```text
POST /api/device/report              Authorization: Bearer dev_…   {"state": {"poolTemp": 24.5}}
  → {"ok": true, "state_received": true, "commands": [{"id": "…", "action": "pump_on", "payload": {"forceState": "ON"}}]}
POST /api/device/commands/{id}/ack   {"ok": true, "result": "pompe allumée"}
```

Les objets JSON plats sont aussi acceptés, par exemple
`{"device":"shower-pump","event":"high_water","pump_on":true,"uptime_s":120}`. Envoie
`Content-Type: application/json` ; le contenu JSON reste traité si cet en-tête manque. Un corps vide
est un simple battement de cœur (`state_received: false`) ; un JSON malformé est refusé avec HTTP 400.
Le contenu des rapports se consulte dans **Maison connectée → Rapports reçus** ou **Admin → Appareils**.
Les appels HTTP, y compris les rapports réussis, apparaissent dans **Admin → Requêtes**.

Sans nouvelles depuis 3 minutes, l'appareil apparaît hors ligne ; une action non récupérée en 10 minutes
expire. L'historique d'état est gardé 30 jours.

Dans **Admin → Appareils → Modifier → Alertes automatiques**, une règle associe un événement reçu
(`event`) à un titre et un message. Le modèle **Risque débordement douche** écoute `high_water` :
`{"event":"high_water","pump_on":true}` ou `{"state":{"event":"high_water"}}`.
Le hub crée une alerte rouge en haut de l'accueil, conserve l'incident dans Maison connectée et envoie
un push prioritaire à tous les comptes actifs abonnés aux alertes IoT, y compris sans accès aux commandes
domotiques. La nouvelle préférence **Alertes des appareils connectés** est activée par défaut.
Les rapports répétés mettent à jour le même incident sans renvoyer le push. **Marquer comme réglée**
ne commande pas la pompe ; un nouveau déclenchement après résolution crée une nouvelle alerte.
`pump_on` ou `pump_off` seuls ne prouvent pas que le risque d'eau haute est réglé.

## Sécurité

| Mesure | Détail |
| --- | --- |
| Accès réseau | Seulement via le tunnel Cloudflare ; le serveur n'écoute que sur 127.0.0.1 dans le CT |
| Sessions | Cookie `HttpOnly`, `Secure`, `SameSite=Lax` ; jeton haché en base ; révocables (Profil, Admin) |
| Mots de passe | Argon2id ; blocage 15 min après 8 échecs |
| Passkeys | WebAuthn avec vérification de l'utilisateur (empreinte, visage ou code du téléphone) |
| Passkey obligatoire | Admin → Réglages : chaque membre doit en créer une ; ensuite le mot de passe seul est refusé |
| Verrou de l'appli | Profil : empreinte redemandée après 1 min à 4 h d'inactivité (appliqué par le serveur) |
| Coffre | Secrets chiffrés (XChaCha20-Poly1305, clé `VAULT_KEY` ou `/data/vault.key`) ; éléments « forts » lisibles/modifiables seulement après une vérification de moins de 5 min ; lectures journalisées (Admin → Journal) ; jamais accessibles par jeton d'API |
| Groupes | Contrôle par section côté serveur (pas seulement masqué dans l'interface) |
| En-têtes | CSP stricte, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy` |
| Partage | Fichiers servis seulement aux membres connectés, non-images en pièce jointe ; effacés après 30 jours sauf épinglés |

Une webapp ne peut pas forcer le verrouillage du téléphone lui-même ; le verrou de l'appli et les éléments
« forts » utilisent la vérification du téléphone (empreinte, visage ou code, au choix d'Android).

Secours si l'admin perd toutes ses passkeys :

```bash
ssh -p 2222 root@127.0.0.1 pct exec 116 -- docker exec home-app-1 home-hub reset-passkeys <identifiant>
```

## Installer l'appli sur Android

1. Ouvrir https://home.linv.dev sur le téléphone → **Télécharger l'appli** (ou directement
   https://home.linv.dev/app/maison.apk), puis ouvrir le fichier et accepter l'installation.
2. Se connecter et accepter les notifications.
3. Sur l'accueil, carte **Mises à jour automatiques** → **Autoriser**. Android ne le demande qu'une fois.
4. Désinstaller l'ancienne version ajoutée depuis Chrome, sinon chaque notification arrive en double.

L'interface vient du site : elle suit chaque déploiement sans mise à jour de l'appli. L'appli elle-même
(dossier `android/`) cherche une nouvelle version peu après chaque utilisation et toutes les 12 h, puis
l'installe en silence. Avant Android 12, une notification demande de confirmer.

Les notifications passent par les services Google Play avec la clé VAPID du hub, comme dans un navigateur :
aucun projet Firebase. Le contenu est chiffré entre le hub et le téléphone.

### Clé de signature

Android n'accepte une mise à jour que si elle porte la même signature que l'appli installée. **Perdre la clé
oblige chacun à désinstaller puis réinstaller l'appli** : garder une copie de `maison.jks` et de son mot de passe
ailleurs que sur le poste. La CI la lit dans deux secrets GitHub, `ANDROID_KEYSTORE_BASE64` et
`ANDROID_KEYSTORE_PASSWORD` ; sans eux, l'image est publiée sans l'APK. Son empreinte publique est dans
`backend/src/android.rs` (passkeys et ouverture des liens) : à modifier si la clé change.

## Installer sur un autre appareil

Dans Profil, activer les notifications pour chaque appareil qui doit les recevoir. Sur iPhone/iPad,
installer d'abord l'appli sur l'écran d'accueil. Les notifications fonctionnent en HTTPS (ou sur
localhost pour le développement), après autorisation dans le navigateur. La clé VAPID est générée
automatiquement dans `VAPID_KEY_FILE` (`/data/vapid.key` dans Docker) ; conserver ce fichier avec le
volume de données pour garder les abonnements après un redémarrage.

## Déploiement

Voir [docs/deployment/proxmox.md](docs/deployment/proxmox.md). En bref : chaque push sur `main` publie
`ghcr.io/linventif/home.linv.dev:latest` (+ `sha-<commit>`) ; le LXC sur pve-colloc récupère la nouvelle
image tout seul (timer toutes les 15 min).

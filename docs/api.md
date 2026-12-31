# API

Toutes les routes sont sous `/api` et répondent en JSON (`{"error": "…"}` en cas d'erreur). Authentification
par cookie de session (webapp) ou par jeton d'API (`Authorization: Bearer hub_…`, créé dans Profil → Jetons
d'API).

| Domaine        | Routes principales                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| Connexion      | `POST /auth/password` (`{login, password}`), `POST /auth/email/request` + `/auth/email/verify` (si SMTP), `POST /auth/passkey/start` + `/finish`, `GET /auth/me` |
| Compte         | `PATCH /account`, `POST /account/password`, `/account/passkeys`, `/account/sessions`, `/account/tokens`            |
| Invitations    | `GET/POST /admin/invites`, `DELETE /admin/invites/{id}`; public: `POST /auth/invite` (look), `POST /auth/join`          |
| Houses (shared server only) | `POST /houses` (create), `POST /houses/enter`, `POST /houses/leave`. A script names its house with its token, or with the `x-maison-house` header |
| Photos         | `POST/DELETE /account/avatar`, `GET /users/{id}/avatar`, `GET/POST/DELETE /cars/{id}/photo` (multipart JPEG `file`, 5 Mo max) |
| Notifications  | `GET /push/key`, `POST /push/subscribe`, `/push/unsubscribe`, `/push/test`, `GET/PUT /push/prefs` |
| Accueil        | `GET /dashboard`, `GET /activity`, `GET /users`                                                                     |
| Voitures       | `GET/POST /cars`, `POST /cars/{id}/take`, `POST /cars/{id}/reserve`, `POST /cars/{id}/charge`, `PATCH /trips/{id}`, `POST /trips/{id}/start`, `/return`, `/cancel`, `GET /trips?from&to` |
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
Les accès `chores` et `rules` se règlent séparément pour le groupe étendu dans Réglages → Membres.

Le journal utilise le jour et le fuseau de la maison. `GET /chores/journal` renvoie
`{today, day, timezone, entries}` ; `day` permet de consulter une autre journée. Une action spontanée
s'enregistre avec `{title, request_id}`. L'acteur et l'heure sont fixés par le serveur. Le client
conserve la même clé `request_id` lorsqu'il réessaie un envoi : cette clé évite les doublons réseau,
tout en autorisant plusieurs actions volontaires identiques dans la journée.

Une tâche cochée alimente automatiquement le même journal. Son annulation retire aussi son entrée ;
les actions spontanées s'annulent par `DELETE /chores/journal/{id}`. L'annulation est limitée au jour
courant et à l'auteur ou un admin. Les actions effectuées restent dans le journal si la tâche
récurrente est renommée ou supprimée, avec le libellé enregistré au moment de la validation.

Un jeton lit et modifie les sections ouvertes à son propriétaire. Il n'a accès ni au compte, ni aux réglages, ni aux
notifications, et il voit la liste des codes sans pouvoir la modifier ni lire un secret. Il s'efface après 90 jours sans
servir, et quand son propriétaire change de mot de passe ou déconnecte ses autres appareils.

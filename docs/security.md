# Sécurité

| Mesure | Détail |
| --- | --- |
| Sessions | Cookie `HttpOnly`, `Secure`, `SameSite=Lax` ; jeton haché en base ; révocables (Profil, Admin) ; finies au bout d'un an quoi qu'il arrive. Les notifications d'un téléphone s'arrêtent avec sa session |
| Mots de passe | Argon2id. 8 essais par quart d'heure depuis une même adresse, 60 par compte toutes adresses confondues : un inconnu ne peut ni deviner, ni bloquer un membre. L'adresse est celle donnée par Cloudflare (`CF-Connecting-IP`), sinon celle de la connexion |
| Passkeys | WebAuthn avec vérification de l'utilisateur (empreinte, visage ou code du téléphone) |
| Passkey obligatoire | Réglages → Avancé → Sécurité : chaque membre doit en créer une ; ensuite, ni le mot de passe ni un code e-mail ne suffisent |
| Changer son accès | Ajouter ou retirer une empreinte, relâcher le verrou, créer un jeton d'API, télécharger la base : redemandé si la dernière vérification a plus de 5 min. Les autres appareils du membre sont prévenus. Changer de mot de passe coupe ses autres appareils et ses jetons |
| Verrou de l'appli | Profil : empreinte redemandée après 1 min à 4 h d'inactivité (appliqué par le serveur) |
| Codes | Secrets chiffrés (XChaCha20-Poly1305, clé `VAULT_KEY` ou `/data/vault.key`) ; éléments « forts » lus et modifiés seulement après une vérification de moins de 5 min ; lectures journalisées (Réglages → Avancé → Journal) |
| Jetons d'API | Pas d'accès au compte, aux réglages, aux notifications ni aux secrets ; effacés après 90 jours sans servir |
| Invitations | 48 h, 10 people, stored hashed, never admin, can be cancelled. The secret is after the `#` of the link, so it is not sent when the page loads |
| Shared server | One database, one set of keys and one photo folder per house. The house is found from the session, and a session of one house opens nothing in another |
| Groupes et sections | Contrôle par section côté serveur, pas seulement masqué dans l'interface ; une section désactivée est fermée à tous |
| Demandes d'autres sites | Toute modification venue d'une autre origine est refusée |
| Adresses données par les membres | Les calendriers externes ne mènent que vers internet, jamais vers le réseau de la maison ; taille, durée et répétitions limitées. Les notifications ne partent que vers les serveurs de Google, Mozilla, Apple et Microsoft |
| En-têtes | CSP stricte, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy` |
| Partage | Fichiers servis seulement aux membres connectés, non-images en pièce jointe ; effacés après 30 jours sauf épinglés |
| Conteneur | Utilisateur sans privilège, aucune capacité système. Derrière un tunnel ou un proxy HTTPS, n'écouter que sur 127.0.0.1 |
| Publication | Actions GitHub figées à un commit ; la clé qui signe l'appli Android ne sert que dans une étape à part, sans code du projet ni bibliothèque |

Une webapp ne peut pas forcer le verrouillage du téléphone lui-même ; le verrou de l'appli et les éléments
« forts » utilisent la vérification du téléphone (empreinte, visage ou code, au choix d'Android).

Secours si l'admin perd toutes ses passkeys :

```bash
docker compose exec app home-hub reset-passkeys <identifiant>
```

Ce qui n'est pas encore le cas : le chiffrement de bout en bout. Aujourd'hui, qui contrôle le serveur peut lire ce qu'il
garde. C'est la prochaine grande étape.

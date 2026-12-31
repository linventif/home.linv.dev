<p align="right"><a href="README.md">English</a> · <b>Français</b></p>

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/hero-night-still.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/hero-day-still.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-night.webp">
  <img src="docs/images/hero-day.webp" width="100%" alt="Maison : une maison dessinée en coupe, toutes ses pièces visibles, à côté du nom de l'appli et des visages de ses habitants">
</picture>

<h1 align="center">L'appli de famille qui ressemble à votre maison</h1>

<p align="center">
Qui a la voiture, ce qui manque dans le frigo, à qui le tour de sortir les poubelles.<br>
Une seule appli pour tous ceux qui vivent sous le même toit, sur un serveur qui est à vous.
</p>

<p align="center">
<a href="https://github.com/linventif/home.linv.dev/actions/workflows/ci.yml"><img src="https://github.com/linventif/home.linv.dev/actions/workflows/ci.yml/badge.svg" alt="État de la CI"></a>
<a href="https://github.com/linventif/home.linv.dev/releases"><img src="https://img.shields.io/github/v/release/linventif/home.linv.dev?label=appli%20Android" alt="Dernière appli Android"></a>
</p>

## Poussez la porte

L'accueil, c'est la maison en coupe. Chaque pièce est une partie de l'appli et dit ce qui s'y passe. On touche une
pièce pour y entrer, et on glisse le doigt pour passer dans celle d'à côté. Ce qui attend une réponse de votre part est
dans la boîte aux lettres.

<p align="center"><img src="docs/images/tour.gif" width="300" alt="Un doigt touche le garage de la maison dessinée, où une voiture bleue est en charge, glisse vers le salon, coche une tâche sous une pluie de confettis, puis revient à la maison sous la neige"></p>

Dehors, les arbres suivent les saisons et la nuit tombe le soir.

<p><img src="docs/images/seasons.webp" width="100%" alt="L'accueil sur trois téléphones : un jour de mai en fleurs, un jour d'octobre avec les feuilles qui tombent, une nuit de décembre avec la neige sur le toit"></p>

## Pièce par pièce

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-agenda.webp" width="100%" alt="Le bureau, avec une table et un calendrier"><br>
      <b>Agenda</b><br>
      La semaine de tout le monde au même endroit. On y ajoute ses agendas Google, Outlook ou Pronote ; un événement
      privé apparaît aux autres comme « Occupé ».
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-shopping.webp" width="100%" alt="La cuisine, avec le frigo et une casserole sur le feu"><br>
      <b>Courses et placards</b><br>
      On écrit « 2 lait » et ça tombe dans le bon rayon. Une fois coché, tout se range dans les placards, qui
      préviennent de ce qu'il faut finir.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-todo.webp" width="100%" alt="La buanderie, avec le lave-linge et les outils"><br>
      <b>Tâches et soucis</b><br>
      Ce qu'il y a à faire aujourd'hui, et à qui le tour. Quelque chose est cassé ? Une photo, et on suit jusqu'à la
      réparation.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-chat.webp" width="100%" alt="Le salon, avec un chat endormi sur le canapé"><br>
      <b>Salon</b><br>
      La conversation de la maison, avec ses nouvelles au milieu : les courses sont faites, la voiture est rentrée.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-cars.webp" width="100%" alt="Le garage, avec une citadine rouge et une électrique bleue"><br>
      <b>Voitures</b><br>
      Qui a pris laquelle, quand elle revient, et si elle est en charge. Deux personnes la veulent en même temps ? Le motif du trajet
      départage.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-notes.webp" width="100%" alt="Le grenier, avec un coffre et des cartons"><br>
      <b>Notes et codes</b><br>
      Le wifi, le code du portail, le numéro du plombier. Les plus sensibles demandent l'empreinte.
    </td>
  </tr>
</table>

Pas de voiture ? Pas de garage. Les pièces inutiles disparaissent de la maison ; une piscine, un portail ou un potager
connectés apparaissent dehors. [Tout ce qu'elle fait, en détail](docs/features.md).

## Chacun la fait sienne

On choisit sa tête, ou on met une photo.

<p><img src="docs/images/people.webp" width="100%" alt="Deux douzaines de personnages dessinés, avec des coiffures, des couleurs de peau, des lunettes et des barbes différentes, et quelques animaux"></p>

On choisit ce qui est garé au garage.

<p><img src="docs/images/cars.webp" width="100%" alt="Six voitures dessinées sur une route : citadine, ancienne, électrique, familiale, utilitaire et cabriolet"></p>

On choisit l'icône sur son téléphone. Sans rien faire, elle suit les saisons, devient hantée à Halloween et se change en
pain d'épices à Noël.

<p><img src="docs/images/icons.webp" width="100%" alt="Les quinze icônes de l'appli, des quatre saisons au chat, au champignon et à la maison en pixels"></p>

## Une personne règle tout, les autres en profitent

Un admin choisit les pièces et leur ordre, et ajoute les membres. À la première visite, chacun est guidé pour ses
notifications et son personnage, et c'est tout.

Sur Android, c'est une vraie appli, qui se met à jour toute seule. Ailleurs, Maison s'installe depuis le navigateur.

<p><img src="docs/images/daily.webp" width="100%" alt="Trois téléphones : une conversation dans le salon, les deux voitures, dont une en charge, et les réglages où l'admin organise la maison"></p>

## Votre maison, votre serveur

- Tout est rangé sur votre propre serveur. Ni pub, ni pistage, ni compte chez quelqu'un d'autre.
- On se connecte avec son empreinte. L'appli peut se verrouiller, et vos autres appareils sont prévenus quand
  une empreinte est ajoutée à votre compte.
- Les codes sont chiffrés dans la base, et les notifications le sont jusqu'au téléphone.
- Chaque nuit, une sauvegarde chiffrée avec [Plakar](https://plakar.io), à activer d'un bouton.

**Pas encore là : le chiffrement de bout en bout.** Aujourd'hui, qui contrôle le serveur peut lire ce qu'il garde. C'est
la prochaine grande étape. [Ce qui protège vos données aujourd'hui](docs/security.md).

## L'essayer

Avec Docker :

```bash
git clone https://github.com/linventif/home.linv.dev.git && cd home.linv.dev
cp .env.example .env      # puis choisir ADMIN_PASSWORD dans ce fichier
docker compose up -d
```

Ouvrir <http://localhost:8080> et se connecter avec `admin`.

Pour s'en servir sur les téléphones, il faut une adresse en HTTPS, à donner aussi dans `PUBLIC_URL` : les empreintes et
les notifications en ont besoin.

> [!NOTE]
> La même appli Android ouvre n'importe quel serveur Maison : scannez le QR code d'une invitation, ou tapez l'adresse du
> vôtre. [Comment ça marche](docs/houses.md).

## Sous le toit

Rust ([axum](https://github.com/tokio-rs/axum)) et SQLite pour le serveur, React et Tailwind CSS pour l'interface, Kotlin
pour Android. Une seule image Docker, un seul fichier de base de données.

| Page | Ce qu'on y trouve |
| --- | --- |
| [Maisons et invitations](docs/houses.md) | Inviter avec un QR code, héberger plusieurs maisons |
| [Développement](docs/development.md) | Lancer le projet, architecture, tests |
| [API](docs/api.md) | Routes et jetons, pour les scripts et la domotique |
| [Assistants IA](docs/mcp.md) | Demander à son assistant de remplir la liste de courses (MCP) |
| [Appareils connectés](docs/devices.md) | Brancher un ESP32, une pompe, un portail |
| [Plugins](docs/plugins.md) | Ajouter une page à soi dans la maison |
| [Appli Android](docs/android.md) | Installer, construire, signer |
| [Site web](docs/website.md) | La page d'accueil de maison.linv.dev |
| [Sauvegardes](docs/backups.md) | Les activer, tout restaurer |
| [Sécurité](docs/security.md) | Ce qui est en place, ce qui manque |
| [Déploiement sur Proxmox](docs/deployment/proxmox.md) | Comment tourne home.linv.dev |

Ces pages et l'interface sont en français pour l'instant. L'anglais arrive, et deviendra la langue par défaut.

## Participer

Maison a commencé comme l'appli d'une seule famille et s'ouvre aux autres.
[Ouvrez un ticket](https://github.com/linventif/home.linv.dev/issues) pour signaler un problème, proposer une pièce ou
offrir un dessin.

<sub>Les personnes, les voitures et les messages des captures sont inventés.</sub>

# Déploiement sur Proxmox (pve-colloc)

Un `terraform apply` dans [`infra/proxmox`](../../infra/proxmox) crée un LXC non privilégié sur pve-colloc,
y installe Docker, pousse `compose.yml` + la surcharge Proxmox + un `.env` généré, et démarre la stack. Le
trafic public n'arrive que par un tunnel Cloudflare qui sort du conteneur : aucun port entrant.

```text
pve-colloc
└── CT 116  home  10.10.10.26 (vmbr1, NAT)  — disques sur le thin pool « nvme »
    ├── /var/lib/docker sur son propre volume (images + volume « data » = base SQLite)
    ├── /opt/home/{compose.yml, compose.proxmox.yml, .env, cloudflared.env}
    ├── /usr/local/bin/homectl  + home-update.timer (récupère les nouvelles images toutes les 15 min)
    └── projet compose « home » :  cloudflared (réseau hôte) → 127.0.0.1:8080 → app (hub Rust + webapp)
```

## Prérequis

- Terraform sur le poste, `TF_VAR_proxmox_api_token` exporté (déjà dans `~/.zshenv`).
- Le transfert SSH vers le nœud : `cloudflared access tcp --hostname pve-colloc.linv.dev/ssh --url 127.0.0.1:2222`.
- **Un tunnel Cloudflare dédié** (Zero Trust → Networks → Tunnels → *Create a tunnel*, type cloudflared) avec
  le nom public `home.linv.dev` → `http://localhost:8080`. Son jeton va dans `terraform.tfvars`
  (`cloudflare_tunnel_token`). Ne pas réutiliser `TF_VAR_cloudflare_tunnel_token` : c'est le tunnel d'un
  autre projet.
- L'image `ghcr.io/linventif/home.linv.dev` **publique** (GitHub → Packages → home.linv.dev → Package
  settings → Change visibility → Public) : le CT la récupère sans identifiants.

## Premier déploiement

```bash
cd infra/proxmox
cp terraform.tfvars.example terraform.tfvars   # remplir ADMIN_USERNAME, cloudflare_tunnel_token…
terraform init
terraform test                                 # vérifications hors ligne
terraform plan -out tfplan                     # relire : 1 CT, 1 pool, 1 déploiement, rien de détruit
terraform apply tfplan
terraform output ops                           # commandes status / logs / update / shell
```

Le premier `apply` prend quelques minutes (installation de Docker, téléchargement des images). L'admin
`ADMIN_USERNAME` est créé au premier démarrage avec le mot de passe généré par Terraform :

```bash
terraform state show 'random_password.generated["ADMIN_PASSWORD"]' | grep result   # ou : terraform console
```

Se connecter, changer ce mot de passe (Profil), ajouter une passkey, puis créer les membres de la famille
dans **Admin → Membres** (identifiant + mot de passe initial à leur transmettre).

## Je veux…

| Je veux…                         | Faire                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| voir l'état                      | `ssh -p 2222 root@127.0.0.1 pct exec 116 -- homectl status`                                     |
| suivre les logs                  | `ssh -t -p 2222 root@127.0.0.1 pct exec 116 -- homectl logs app`                                |
| changer une variable (SMTP…)     | modifier `terraform.tfvars`, `terraform apply`                                                  |
| déployer une nouvelle version    | rien : push sur `main`, la CI publie l'image, le timer la récupère (ou `homectl update`)        |
| publier une nouvelle appli Android | rien : modifier `android/` et pousser sur `main` ; la CI signe l'APK, l'image le contient, les téléphones l'installent |
| épingler / revenir en arrière    | `image_tag = "sha-<commit>"`, `terraform apply`                                                 |
| changer la stack                 | modifier `compose.yml` ou `infra/proxmox/files/compose.proxmox.yml`, `terraform apply`          |
| forcer un redéploiement complet  | `terraform apply -replace=terraform_data.deploy`                                               |
| un shell dans le CT              | `ssh -t -p 2222 root@127.0.0.1 pct enter 116`                                                   |
| sauvegarder la base              | **Admin → Vue d'ensemble → Télécharger une sauvegarde** (copie SQLite cohérente), ou `GET /api/admin/backup` |

## Sauvegardes

Toutes les données sont dans le fichier SQLite du volume Docker `home_data` (sur le disque
`/var/lib/docker` du CT). Pas de vzdump planifié pour l'instant : le seul stockage `backup` du nœud
(`local`) est sur le même disque presque plein. Pour une sauvegarde régulière hors du nœud, récupérer
`/api/admin/backup` avec un jeton d'API admin depuis une autre machine (cron).

## Sécurité

- L'état Terraform contient tous les secrets en clair (jeton du tunnel, SMTP) : il reste local et gitignoré.
- Le hub n'écoute que sur 127.0.0.1 dans le CT ; seul le tunnel y accède.
- `protection = true` (par défaut) empêche Proxmox de supprimer le CT et son disque de données, y compris
  lors d'un remplacement. Le passer à `false` volontairement, `apply`, puis `destroy`.

## Dépannage

- **Le CT ne télécharge rien (apt / DNS)** : vérifier le NAT de vmbr1 sur l'hôte (`nat-vmbr1.service`).
- **`pull access denied` sur ghcr.io** : l'image est encore privée (voir prérequis).
- **Passkey refusée** : `PUBLIC_URL` doit être exactement l'URL ouverte sur le téléphone (`https://home.linv.dev`).
- **404 / 502 via le tunnel** : le nom public du tunnel doit pointer vers `http://localhost:8080`.
- **Mot de passe oublié** : un admin en définit un nouveau dans **Admin → Membres → Modifier**.

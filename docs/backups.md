# Sauvegardes

**Réglages → Avancé → Sauvegardes → Activer.** Le hub affiche une phrase secrète : **la noter**, sans elle les
sauvegardes sont illisibles. Ensuite, chaque nuit vers 3 h, il met de côté la base, les photos et ses clés dans
`/backups`, relit la copie, puis garde une sauvegarde par jour sur une semaine, par semaine sur cinq semaines et par
mois sur un an. Les admins reçoivent une notification si une nuit rate.

`/backups` est par défaut un volume Docker du même serveur. Pour survivre à une panne de disque, donner dans `.env` un
dossier d'un autre disque ou du réseau, appartenant à l'utilisateur 10001 : `BACKUPS=/mnt/mon-disque`.

Tout restaurer, sur le même serveur ou sur un nouveau (la phrase est demandée si le serveur est neuf) :

```bash
docker compose stop app
docker compose run --rm app home-hub restore            # la dernière ; ajouter un identifiant pour une autre
docker compose up -d
```

Ce qui était là avant est gardé dans `/data/before-restore-…`.

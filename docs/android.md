# Appli Android

## Installer

1. Ouvrir https://home.linv.dev sur le téléphone → **Télécharger l'appli** (ou directement
   https://home.linv.dev/app/maison.apk), puis ouvrir le fichier et accepter l'installation.
2. Se connecter.
3. Se laisser guider : notifications, mises à jour automatiques, personnage, couleurs. Android ne demande chaque
   autorisation qu'une fois.
4. Désinstaller l'ancienne version ajoutée depuis Chrome, sinon chaque notification arrive en double.

L'interface vient du site : elle suit chaque déploiement sans mise à jour de l'appli. L'appli elle-même
(dossier `android/`) cherche une nouvelle version peu après chaque utilisation et toutes les 12 h, puis
l'installe en silence. Avant Android 12, une notification demande de confirmer.

Les notifications passent par les services Google Play avec la clé VAPID du hub, comme dans un navigateur :
aucun projet Firebase. Le contenu est chiffré entre le hub et le téléphone.

## Icônes

Les 15 icônes sont dessinées dans `icons/icons.mjs`. Après une modification, `cd icons && bun install && bun run build`
refait les images d'Android, du site et les entrées du manifeste. Android ne change d'icône qu'une fois l'appli
quittée ; certains lanceurs retirent alors le raccourci de l'écran d'accueil.

## Clé de signature

Android n'accepte une mise à jour que si elle porte la même signature que l'appli installée. **Perdre la clé
oblige chacun à désinstaller puis réinstaller l'appli** : garder une copie de `maison.jks` et de son mot de passe
ailleurs que sur le poste. La CI la lit dans deux secrets GitHub, `ANDROID_KEYSTORE_BASE64` et
`ANDROID_KEYSTORE_PASSWORD` ; sans eux, l'image est publiée sans l'APK. Son empreinte publique est dans
`backend/src/android.rs` (passkeys et ouverture des liens) : à modifier si la clé change.

## Pour un autre hub

L'APK publié ici n'ouvre que home.linv.dev, et un hub installé à une autre adresse ne le propose pas. Pour le sien :

1. Faire un fork du dépôt, puis y remplacer l'adresse, dans l'appli et dans `HUB_URL` de la CI :

   ```bash
   grep -rlF home.linv.dev android/app/src android/app/build.gradle.kts | xargs sed -i 's/home\.linv\.dev/maison.example.com/'
   sed -i 's#HUB_URL: .*#HUB_URL: https://maison.example.com#' .github/workflows/ci.yml
   ```

2. Créer une clé et la garder précieusement :
   `keytool -genkeypair -v -keystore maison.jks -alias maison -keyalg RSA -keysize 4096 -validity 10000`.
3. Copier son empreinte SHA-256 (`keytool -list -v -keystore maison.jks`) dans `CERT_SHA256`, dans
   `backend/src/android.rs` : sans elle, on ne peut pas se connecter avec son empreinte dans l'appli.
4. Ajouter au fork les deux secrets GitHub ci-dessus. La CI construit et signe l'appli, puis publie l'image qui la
   contient : la mettre dans `compose.yml` à la place de `ghcr.io/linventif/home.linv.dev`.

Sans construire d'appli, Maison s'installe depuis le navigateur : Chrome → menu → « Ajouter à l'écran d'accueil ».

## Les autres appareils

Dans Profil, activer les notifications pour chaque appareil qui doit les recevoir. Sur iPhone/iPad,
installer d'abord l'appli sur l'écran d'accueil. Les notifications fonctionnent en HTTPS (ou sur
localhost pour le développement), après autorisation dans le navigateur. La clé VAPID est générée
automatiquement dans `VAPID_KEY_FILE` (`/data/vapid.key` dans Docker) ; conserver ce fichier avec le
volume de données pour garder les abonnements après un redémarrage.

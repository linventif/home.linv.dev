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

## Use it with your own server

The published app opens any Maison server: scan the QR code of an invitation, or type the address of yours. See
[Houses and invitations](houses.md).

To publish an app of your own, signed with your key and opening your server first:

1. Create a key and keep it safe:
   `keytool -genkeypair -v -keystore maison.jks -alias maison -keyalg RSA -keysize 4096 -validity 10000`.
2. Copy its SHA-256 fingerprint (`keytool -list -v -keystore maison.jks`) into `CERT_SHA256`, in
   `backend/src/android.rs`: without it, nobody can sign in with their fingerprint in the app.
3. Build with `./gradlew :app:assembleRelease -PhubUrl=https://maison.example.com`, or fork the project and add the two
   GitHub secrets above.

## Les autres appareils

Dans Profil, activer les notifications pour chaque appareil qui doit les recevoir. Sur iPhone/iPad,
installer d'abord l'appli sur l'écran d'accueil. Les notifications fonctionnent en HTTPS (ou sur
localhost pour le développement), après autorisation dans le navigateur. La clé VAPID est générée
automatiquement dans `VAPID_KEY_FILE` (`/data/vapid.key` dans Docker) ; conserver ce fichier avec le
volume de données pour garder les abonnements après un redémarrage.

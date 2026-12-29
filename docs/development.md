# Développement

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

## Lancer le projet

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

Toutes les variables d'environnement sont décrites dans [`.env.example`](../.env.example).

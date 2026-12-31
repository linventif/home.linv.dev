# syntax=docker/dockerfile:1.7
# Image unique : le serveur Rust sert l'API et la webapp (PWA) compilée.

FROM oven/bun:1 AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
RUN bun run build

FROM oven/bun:1 AS site
WORKDIR /app
COPY website/package.json website/bun.lock website/
RUN cd website && bun install --frozen-lockfile
COPY website/ website/
COPY frontend/src/ frontend/src/
COPY docs/images/ docs/images/
RUN cd website && bunx astro build

FROM rust:1-slim-bookworm AS server
WORKDIR /app/backend
# Couche de dépendances mise en cache tant que Cargo.toml/Cargo.lock ne changent pas.
COPY backend/Cargo.toml backend/Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY backend/ ./
ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}
RUN touch src/main.rs && cargo build --release --locked

# Encrypted backups (backend/src/backup.rs). Version and checksums: github.com/PlakarKorp/plakar/releases
FROM debian:bookworm-slim AS plakar
ARG TARGETARCH
ARG PLAKAR_VERSION=1.1.8
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && case "${TARGETARCH:-amd64}" in \
        amd64) sum=67c6237eb26ef2cb864941e8444b8877fa6531a0fc9b2a332653b455ea2831b4 ;; \
        arm64) sum=bf368df15f325e6e59ca21d574e1b7d0c78f52e63221cfc3e7b59b3f31a1db1b ;; \
        *) echo "no Plakar build for ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
    && curl -fsSL -o /tmp/plakar.tar.gz "https://github.com/PlakarKorp/plakar/releases/download/v${PLAKAR_VERSION}/plakar_${PLAKAR_VERSION}_linux_${TARGETARCH:-amd64}.tar.gz" \
    && echo "$sum  /tmp/plakar.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/plakar.tar.gz -C /usr/local/bin plakar

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /data hub \
    && mkdir -p /data /backups && chown hub /data /backups
COPY --from=plakar /usr/local/bin/plakar /usr/local/bin/plakar
COPY --from=server /app/backend/target/release/home-hub /usr/local/bin/home-hub
COPY --from=web /app/frontend/dist /app/public
COPY --from=site /app/website/dist /app/site
# Appli Android servie par le hub (maison.apk + version.json), déposée ici par la CI. Vide en local.
COPY android/dist/ /app/public/app/
ENV STATIC_DIR=/app/public \
    DATABASE_URL=sqlite:///data/home.db \
    UPLOAD_DIR=/data/uploads \
    VAULT_KEY_FILE=/data/vault.key \
    VAPID_KEY_FILE=/data/vapid.key \
    HOUSES_DIR=/data/houses \
    BACKUP_DIR=/backups \
    PLUGINS_DIR=/data/plugins \
    BIND_ADDR=0.0.0.0:8080 \
    RUST_LOG=home_hub=info,tower_http=warn
USER hub
VOLUME /data
EXPOSE 8080
CMD ["home-hub"]

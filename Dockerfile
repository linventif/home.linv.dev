# syntax=docker/dockerfile:1.7
# Image unique : le serveur Rust sert l'API et la webapp (PWA) compilée.

FROM oven/bun:1 AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
RUN bun run build

FROM rust:1-slim-bookworm AS server
WORKDIR /app/backend
# Couche de dépendances mise en cache tant que Cargo.toml/Cargo.lock ne changent pas.
COPY backend/Cargo.toml backend/Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY backend/ ./
ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}
RUN touch src/main.rs && cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /data hub \
    && mkdir -p /data && chown hub /data
COPY --from=server /app/backend/target/release/home-hub /usr/local/bin/home-hub
COPY --from=web /app/frontend/dist /app/public
# Appli Android servie par le hub (maison.apk + version.json), déposée ici par la CI. Vide en local.
COPY android/dist/ /app/public/app/
ENV STATIC_DIR=/app/public \
    DATABASE_URL=sqlite:///data/home.db \
    UPLOAD_DIR=/data/uploads \
    VAULT_KEY_FILE=/data/vault.key \
    VAPID_KEY_FILE=/data/vapid.key \
    BIND_ADDR=0.0.0.0:8080 \
    RUST_LOG=home_hub=info,tower_http=warn
USER hub
VOLUME /data
EXPOSE 8080
CMD ["home-hub"]

# syntax=docker/dockerfile:1
FROM node:24-alpine AS front
WORKDIR /front
COPY frontend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY frontend/ ./
RUN npm run build

FROM rust:1-bookworm AS back
WORKDIR /back
COPY backend/ ./
# Caches BuildKit : registre cargo et dossier target conservés entre deux builds.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/back/target \
    cargo build --release && cp target/release/copro-libre /copro-libre

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=back /copro-libre /app/copro-libre
COPY --from=front /front/build /app/public
EXPOSE 8080
CMD ["/app/copro-libre"]

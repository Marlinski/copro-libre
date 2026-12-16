FROM node:24-alpine AS front
WORKDIR /front
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM rust:1-bookworm AS back
WORKDIR /back
COPY backend/ ./
RUN cargo build --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=back /back/target/release/copro-libre /app/copro-libre
COPY --from=front /front/build /app/public
EXPOSE 8080
CMD ["/app/copro-libre"]

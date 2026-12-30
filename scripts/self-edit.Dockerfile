# Lingkungan Linux lokal untuk pemeriksaan salinan sumber. Hanya operator
# yang menyiapkan image dan menentukan ID, agen tidak melakukan build image.
FROM oven/bun:1.5.0 AS bun
FROM rust:bookworm
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update && apt-get install --no-install-recommends -y \
    build-essential pkg-config libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
    librsvg2-dev libssl-dev libxdo-dev libdbus-1-dev python3 coreutils ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/lumimi
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY Cargo.toml Cargo.lock ./
COPY core/Cargo.toml core/
COPY core/src/lib.rs core/src/
COPY engine/Cargo.toml engine/
COPY engine/src/lib.rs engine/src/
COPY agent-shell/Cargo.toml agent-shell/
COPY agent-shell/src/main.rs agent-shell/src/
RUN cargo fetch --locked --target "$(rustc -vV | sed -n 's/^host: //p')" \
    && chmod -R a+rX /usr/local/cargo /usr/local/rustup /opt/lumimi
ENV CARGO_NET_OFFLINE=true CARGO_HOME=/usr/local/cargo RUSTUP_HOME=/usr/local/rustup
USER 10001:10001
WORKDIR /work

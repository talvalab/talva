FROM golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f AS build
WORKDIR /src
COPY chain/go.mod chain/go.sum ./
RUN go mod download
COPY chain/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/talvad ./cmd/talvad

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/.local /app/chain/.build /app/economics/policy /app/scripts \
    && chown 10001:10001 /app/.local && chmod 0700 /app/.local
COPY --from=build /out/talvad /app/chain/.build/talvad
COPY economics/policy/tlv.json /app/economics/policy/tlv.json
COPY scripts/devnet.py /app/scripts/devnet.py
USER 10001:10001
WORKDIR /app
CMD ["python3", "scripts/devnet.py", "up"]

FROM node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS ui
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY backend/internal/webui/version.txt /src/backend/internal/webui/
RUN npm run typecheck && npm run build

FROM golang:1.26.12-alpine@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd AS build
WORKDIR /src
ARG GOPROXY=https://proxy.golang.org,direct
COPY go.mod go.sum ./
RUN GOPROXY="${GOPROXY}" go mod download -x && go mod verify
COPY backend/ backend/
COPY --from=ui /src/backend/internal/webui/dist backend/internal/webui/dist
ARG ENVSHELF_GIT_COMMIT=unknown
RUN if [ "$ENVSHELF_GIT_COMMIT" != unknown ]; then \
        test "${#ENVSHELF_GIT_COMMIT}" -eq 40 && printf '%s\n' "$ENVSHELF_GIT_COMMIT" | grep -Eq '^[0-9a-f]{40}$' || exit 1; \
    fi \
    && GOPROXY="${GOPROXY}" CGO_ENABLED=0 go build -mod=readonly -trimpath \
        -ldflags "-X github.com/valuetodays/envshelf/backend/internal/httpapi.buildGitCommit=$ENVSHELF_GIT_COMMIT" \
        -o /envshelf ./backend/cmd/envshelf

FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
RUN addgroup -g 10001 envshelf && adduser -D -H -u 10001 -G envshelf envshelf \
    && mkdir /data && chmod 700 /data && chown 10001:10001 /data
COPY --from=build /envshelf /usr/local/bin/envshelf
USER 10001:10001
ENV ENVSHELF_DATA_DIR=/data ENVSHELF_LISTEN_ADDR=0.0.0.0:8080
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=3s --start-period=3s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/usr/local/bin/envshelf"]
CMD ["serve"]

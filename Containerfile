# Image of Finanzen. This file compiles nothing. make build writes the
# tested output to build/dist: the server in one file, the page, and
# package.json. IMAGE_PREPARE copies it into the image context as dist/.
# The server imports no package at run time, so the image has no node_modules.
# NODE_VERSION is the Node major. The CI workflow passes the same value.

ARG NODE_VERSION=24

FROM docker.io/library/node:${NODE_VERSION}-bookworm-slim

WORKDIR /app

COPY dist/ ./

# Root inside the container is the invoking user under rootless Podman,
# so the mounted data folder stays owned by that user.
USER root

# The server defaults to 127.0.0.1, which published ports cannot reach.
ENV PORT=8443 FINANCE_HOST=0.0.0.0 FINANCE_DIR=/data
EXPOSE 8443

ENTRYPOINT ["node", "server/main.js"]

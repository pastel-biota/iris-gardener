# syntax=docker/dockerfile:1

# Builds the console as a static SPA and serves it with nginx on port 8080.
# The Iris origin is entered on the login screen, unless IRIS_ORIGIN fixes it when the
# container starts. Add the origin you serve this from to Iris' `ingest.cors_origin`.
#
#   docker build -t iris-gardener .
#   docker run -p 5174:8080 -e IRIS_ORIGIN=https://iris.example.com iris-gardener

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
# Allow exactly the inline scripts of this build in the CSP (docker/security-headers.inc).
RUN sed "s|__CSP_SCRIPT_HASHES__|$(node scripts/csp-script-hashes.mjs build/client/index.html)|" \
      docker/security-headers.inc > /src/security-headers.inc.template

FROM nginxinc/nginx-unprivileged:stable-alpine
# The base image's entrypoint fills in the template. The filter keeps nginx's own variables
# (`$uri`) from being replaced by environment variables with the same name.
ENV IRIS_ORIGIN="" NGINX_ENVSUBST_FILTER="^IRIS_(ORIGIN|CONNECT_SRC)$"
COPY --chmod=755 docker/15-iris-connect-src.envsh /docker-entrypoint.d/
COPY docker/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /src/security-headers.inc.template /etc/nginx/templates/
COPY --from=build /src/build/client /usr/share/nginx/html
EXPOSE 8080

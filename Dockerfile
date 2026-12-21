# syntax=docker/dockerfile:1

# Builds the console as a static SPA and serves it with nginx on port 8080.
# The Iris origin is entered on the login screen, so the image has no Iris-specific
# configuration; add the origin you serve this from to Iris' `ingest.cors_origin`.
#
#   docker build -t iris-gardener .
#   docker run -p 5174:8080 iris-gardener

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/build/client /usr/share/nginx/html
EXPOSE 8080

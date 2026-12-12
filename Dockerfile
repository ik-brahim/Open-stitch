# Open Stitch — production image: a static build served by unprivileged nginx.

# 1. build: copy the app and stamp a build id on asset URLs (no npm packages)
FROM node:22-alpine AS build
WORKDIR /app
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA}
COPY package.json ./
COPY scripts ./scripts
COPY index.html manifest.webmanifest sw.js robots.txt ./
COPY css ./css
COPY js ./js
COPY icons ./icons
RUN node scripts/build.mjs

# 2. serve: non-root nginx on port 8080
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

# syntax=docker/dockerfile:1

# Same pinned images as vpn-ui. Bump both together, on purpose.
ARG NODE_IMAGE=node:26.13.1-alpine
ARG ALPINE_IMAGE=alpine:3.24.4

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Plain Alpine plus the node binary: no npm at runtime.
FROM ${ALPINE_IMAGE}
RUN apk add --no-cache libstdc++ libgcc libatomic \
  && addgroup -g 1000 node && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --chown=node:node start.mjs join-code.ts ./
COPY --chown=node:node lib/db.ts lib/history.ts lib/joinCode.ts ./lib/
COPY --chown=node:node agent ./agent
COPY --chown=node:node migrations ./migrations
USER node
EXPOSE 8080
# Set ROLE to "panel" or "agent".
# Node takes 16 KB of headers, and the cookies of other apps on the same
# domain come along with every request.
CMD ["node", "--max-http-header-size=65536", "start.mjs"]

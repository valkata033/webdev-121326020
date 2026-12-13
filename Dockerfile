FROM node:22-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma/schema.prisma prisma/schema.prisma
RUN npm run db:generate
COPY web/ web/
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/node_modules/.prisma/ /app/node_modules/.prisma/
COPY --from=build /app/web/dist/ /app/web/dist/
COPY src/ src/
USER node
EXPOSE 3000
CMD ["node", "src/server.mjs"]

FROM node:20-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
RUN npm ci

FROM node:20-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# Migration assets — see identity-core/infra/docker/Dockerfile.
COPY --from=build /app/.sequelizerc ./
COPY --from=build /app/src/config ./src/config
COPY --from=build /app/src/migrations ./src/migrations
COPY --from=build /app/src/models ./src/models
EXPOSE 3000
CMD ["node", "dist/index.js"]

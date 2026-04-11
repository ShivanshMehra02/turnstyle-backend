FROM node:20-slim AS deps
WORKDIR /app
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
COPY --from=build /app/src/lib ./src/lib
COPY --from=build /app/src/scripts ./src/scripts
EXPOSE 3004 50054
CMD ["node", "dist/index.js"]

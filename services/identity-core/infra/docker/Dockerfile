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
# proto-loader resolves `path.resolve(__dirname, '../../proto')` from
# /app/dist/grpc/proto-loader.js → /app/proto. The .proto files live
# at services/identity-core/proto/ (top level, not under src/), so the
# build stage already has them at /app/proto via COPY . .
COPY --from=build /app/proto ./proto
# Migration assets (sequelize-cli reads these at runtime via .sequelizerc).
# Required by `npm run db:migrate` from inside the container.
COPY --from=build /app/.sequelizerc ./
COPY --from=build /app/src/config ./src/config
COPY --from=build /app/src/migrations ./src/migrations
COPY --from=build /app/src/models ./src/models
COPY --from=build /app/src/lib ./src/lib
COPY --from=build /app/src/scripts ./src/scripts
EXPOSE 3003 50053
CMD ["node", "dist/index.js"]

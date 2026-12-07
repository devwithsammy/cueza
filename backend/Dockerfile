# Build context: repository root (the API depends on the shared engine workspace).
#   docker build -f backend/Dockerfile -t tamatsuki-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY engine/package.json engine/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace engine --workspace backend --include-workspace-root
COPY engine engine
COPY backend backend
RUN npm run build -w engine && npm run build -w backend
RUN npm prune --omit=dev --workspace engine --workspace backend --include-workspace-root

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/engine/package.json engine/
COPY --from=build /app/engine/dist engine/dist
COPY --from=build /app/backend/package.json backend/
COPY --from=build /app/backend/dist backend/dist
RUN mkdir -p /app/backend/uploads && chown -R node:node /app/backend/uploads
USER node
WORKDIR /app/backend
EXPOSE 4002
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:4002/api/health || exit 1
CMD ["node", "dist/server.js"]

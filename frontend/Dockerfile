# Build context: repository root.
#   docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t tamatsuki-web .
FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=http://localhost:4002
ARG API_PROXY_TARGET=
ARG NEXT_PUBLIC_BUY_ME_A_COFFEE_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL API_PROXY_TARGET=$API_PROXY_TARGET NEXT_PUBLIC_BUY_ME_A_COFFEE_URL=$NEXT_PUBLIC_BUY_ME_A_COFFEE_URL NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY engine/package.json engine/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace engine --workspace frontend --include-workspace-root
COPY engine engine
COPY frontend frontend
RUN npm run build -w engine && npm run build -w frontend

FROM node:22-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/engine/package.json engine/
COPY --from=build /app/engine/dist engine/dist
COPY --from=build /app/frontend frontend
USER node
WORKDIR /app/frontend
EXPOSE 3002
CMD ["npx", "next", "start", "-p", "3002"]

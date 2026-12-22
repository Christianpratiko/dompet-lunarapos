# ---- build the PWA ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY svelte.config.js vite.config.ts tsconfig.json ./
COPY src ./src
COPY static ./static
RUN npm run build

# ---- runtime: static PWA + API ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server ./server
RUN cd server && npm install --omit=dev --no-audit --no-fund
COPY --from=build /app/build ./public
EXPOSE 3000
CMD ["node", "server/index.mjs"]

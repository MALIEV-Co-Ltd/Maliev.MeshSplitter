FROM node:26-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY shared /app/shared
COPY frontend ./
ENV VITE_SHOPIFY_STORE_DOMAIN=shop.maliev.com
ENV VITE_ASSET_BASE=/tools/mesh-splitter/
RUN npm run build
RUN NODE_USE_ENV_PROXY=1 node ./scripts/install-casework.mjs /app/casework

FROM node:26-bookworm-slim AS backend
WORKDIR /app
COPY backend/package*.json ./backend/
RUN npm --prefix backend ci --omit=dev
COPY shared ./shared
COPY backend ./backend
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
COPY --from=frontend-build /app/casework ./casework
ENV NODE_ENV=production
ENV FRONTEND_DIST_DIR=/app/frontend/dist
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "--prefix", "backend", "start"]

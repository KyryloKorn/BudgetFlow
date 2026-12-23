FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --ignore-scripts
COPY . .
RUN npm run generate -w server && npm run build

FROM build AS demo
EXPOSE 4000 4001
CMD ["node", "server/scripts/local-demo.ts"]

FROM node:24-alpine AS app
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --ignore-scripts --workspace=server
COPY --from=build /app/server/src server/src
COPY --from=build /app/web/dist web/dist
USER node
EXPOSE 4000
CMD ["node", "server/src/index.ts"]

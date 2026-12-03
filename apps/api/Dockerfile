FROM node:22-alpine AS base
WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN npm install --workspaces --include-workspace-root

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY docs ./docs

RUN npm run build --workspace=@worksphere/shared && npm run build --workspace=@worksphere/api

EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]

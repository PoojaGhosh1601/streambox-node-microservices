# One image definition for every service:  docker build --build-arg SERVICE=user-service .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json tsconfig.json tsconfig.base.json ./
COPY packages ./packages
COPY services ./services
RUN npm install --no-audit --no-fund
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine
ARG SERVICE
ENV NODE_ENV=production SERVICE=${SERVICE}
WORKDIR /app
COPY --from=build /app /app
USER node
WORKDIR /app/services/${SERVICE}
CMD ["node", "dist/main.js"]

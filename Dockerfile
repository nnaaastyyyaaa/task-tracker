FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json prisma7.config.ts ./
COPY packages/task-board/package.json ./packages/task-board/
COPY prisma ./prisma

RUN npm ci --omit=dev --ignore-scripts \
  && npm rebuild bcrypt \
  && npx prisma generate

COPY packages ./packages
COPY src ./src
COPY scripts ./scripts
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA \
    NODE_ENV=production \
    HOST=0.0.0.0

EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
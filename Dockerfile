# ── СТАДИЯ 1: сборка ───────────────────────────────────────────
FROM node:24.22.1-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./
COPY . .

RUN npx prisma generate
RUN npm run build

# ── СТАДИЯ 2: production-образ ─────────────────────────────────
# Debian (glibc), а не Alpine: для better-sqlite3 публикуются готовые
# бинарники под glibc, на musl пришлось бы тащить компилятор в образ.
FROM node:24.22.1-bookworm-slim AS production

WORKDIR /app

# openssl нужен Prisma CLI (migrate deploy), ca-certificates — для HTTPS к API MAX.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# prisma CLI нужен в рантайме для `migrate deploy`, поэтому ставим и dev-зависимости.
COPY package*.json ./
RUN npm ci --include=dev && npm cache clean --force

COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npx prisma generate

COPY --from=builder /app/dist ./dist

# Начальные данные (JSON) читаются только seed-скриптом при первом старте.
COPY data ./data

# Скрипт бэкапа БД (npm run db:backup внутри контейнера).
COPY scripts ./scripts

RUN mkdir -p /app/dbdata && chown node:node /app/dbdata

ENV NODE_ENV=production

USER node

EXPOSE 3000

# Проверка живости приложения (Docker/K8s/оркестратор).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/prisma/seed-if-empty.js && node dist/main.js"]

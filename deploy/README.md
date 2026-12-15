# Деплой: HTTPS-прокси, бэкапы, сессии

## 1. HTTPS через nginx (профиль `tls`)

Схема: `nginx (80/443) → app:3000` внутри compose-сети.

### Быстрый тест с самоподписанным сертификатом

```bash
sh deploy/gen-self-signed-cert.sh     # создаст deploy/certs/fullchain.pem + privkey.pem
docker compose --profile tls up -d --build
```

Открыть `https://localhost/admin` (браузер предупредит о самоподписанном сертификате — это нормально для теста).
`http://localhost` будет перенаправлен на `https://localhost` (301).

### Production (Let's Encrypt)

1. Получите сертификат certbot'ом (webroot указывает в `deploy/certbot-www`):

   ```bash
   docker run --rm -p 80:80 \
     -v "$PWD/deploy/certs:/etc/letsencrypt" \
     -v "$PWD/deploy/certbot-www:/var/www/certbot" \
     certbot/certbot certonly --webroot -w /var/www/certbot \
     -d bot.example.ru --agree-tos -m admin@example.ru --no-eff-email
   ```

2. Положите файлы в `deploy/certs/` под именами, которые ждёт nginx:

   ```bash
   cp deploy/certs/live/bot.example.ru/fullchain.pem deploy/certs/fullchain.pem
   cp deploy/certs/live/bot.example.ru/privkey.pem   deploy/certs/privkey.pem
   ```

   (или поправьте пути в `deploy/nginx/rinh-max-bot.conf`).

3. Перезапустите nginx: `docker compose --profile tls restart nginx`.

### Cookie и HTTPS

- `COOKIE_SECURE` **пусто** → secure-cookie включаются при `NODE_ENV=production` (правильно для TLS).
- `COOKIE_SECURE=false` → только если приложение открыто по HTTP без TLS.
- В Dockerfile/compose доверенный прокси включён (`trust proxy`), поэтому `X-Forwarded-Proto` от nginx учитывается.

### Закрыть прямой доступ к приложению

В `docker-compose.yml` порт приложения опубликован для отладки. В production уберите/замените на
локальный:

```yaml
    ports:
      - '127.0.0.1:${PORT:-3000}:3000'
```

## 2. Бэкапы SQLite (WAL-safe)

`scripts/backup-db.js` использует online backup API better-sqlite3 — копия корректна даже при
активной записи и включённом WAL. Внутри контейнера:

```bash
docker compose exec -T app node scripts/backup-db.js
```

Файлы пишутся в `<каталог БД>/backups` (в контейнере `/app/dbdata/backups`, т.е. в volume).
Настройки: `BACKUP_DIR`, `BACKUP_KEEP_DAYS` (по умолчанию 14 дней).

Cron на хосте (ежедневно в 03:30):

```cron
30 3 * * * cd /opt/max-bot && docker compose exec -T app node scripts/backup-db.js >> /var/log/max-bot-backup.log 2>&1
```

Восстановление: остановить приложение, положить нужный `app-*.db` как `app.db` в volume
(`docker compose cp` или временный контейнер), запустить снова. Файлы `-wal`/`-shm` удалить.

## 3. Сессии

Сессии админки хранятся в SQLite (`sessions.db` рядом с БД, путь можно задать `SESSION_DB_PATH`).
Они переживают перезапуск контейнера. Для нескольких реплик нужен общий внешний store
(например, PostgreSQL/Redis) — SQLite-файл на нескольких контейнерах не годится.

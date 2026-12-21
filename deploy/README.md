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

   (или поправьте пути в `deploy/nginx/max-abit-bot.conf`).

3. Перезапустите nginx: `docker compose --profile tls restart nginx`.

### Cookie и HTTPS

- `COOKIE_SECURE` **пусто** → secure-cookie включаются при `NODE_ENV=production` (правильно для TLS).
- `COOKIE_SECURE=false` → только если приложение открыто по HTTP без TLS.
- В Dockerfile/compose доверенный прокси включён (`trust proxy`), поэтому `X-Forwarded-Proto` от nginx учитывается.

### Закрыть прямой доступ к приложению

В `docker-compose.yml` порт приложения уже опубликован только на localhost, чтобы админка не
была доступна в обход nginx:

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
30 3 * * * cd /var/www/max-abit-bot && docker compose exec -T app node scripts/backup-db.js >> /var/log/max-abit-bot-backup.log 2>&1
```

Восстановление: остановить приложение, положить нужный `app-*.db` как `app.db` в volume
(`docker compose cp` или временный контейнер), запустить снова. Файлы `-wal`/`-shm` удалить.

## 3. Сессии

Сессии админки хранятся в SQLite (`sessions.db` рядом с БД, путь можно задать `SESSION_DB_PATH`).
Они переживают перезапуск контейнера. Для нескольких реплик нужен общий внешний store
(например, PostgreSQL/Redis) — SQLite-файл на нескольких контейнерах не годится.

## 4. Диагностика бота («бот молчит»)

```bash
npm run bot:diagnose
```

Скрипт показывает:
1. **`/me`** — валиден ли `BOT_TOKEN` и какому боту он принадлежит (должен совпасть с вашим).
2. **`/updates`** — сколько событий лежит на сервере MAX необработанными.
   - **0** — всё в порядке, бот забирает события.
   - **> 0** при работающем приложении — long polling в процессе не читает обновления
     (сеть/прокси/лимит API). Начиная с текущей версии `BotLauncher` перезапускает
     опрос автоматически (в логах: `Long polling остановился ... Переподключение`).

Дополнительно можно включить внутренние логи SDK:

```bash
# PowerShell
$env:DEBUG='one-me:*'; npm run start:dev
```

Проверка конфигурации перед запуском:

```bash
node -e "require('dotenv').config({quiet:true});console.log('token:',process.env.BOT_TOKEN?process.env.BOT_TOKEN.length+' симв.':'ПУСТО')"
```

Типичные причины молчания: неверный/отозванный токен (`401 verify.token`), нет исходящего
доступа к `platform-api.max.ru` (VPN/прокси), либо long polling остановился после сетевого
сбоя (лечится watchdog'ом).

## 5. Размещение на сервере (регламент платформы)

Ожидаемая раскладка: каталог проекта `/var/www/${PROJECT_NAME}`, владелец `www-data:webadmin`,
конфиги в корне (`.env`, `docker-compose.yml`), сертификаты в `deploy/certs` (аналог `ssl/`
в других проектах), служебные каталоги в `docker/`.

Соответствие имён из шаблона платформы:

| В шаблоне | В этом проекте |
|---|---|
| `SECRET_KEY` | `SESSION_SECRET` (сессии админки) |
| пароли | `SUPER_ADMIN_PASSWORD`, `BOT_TOKEN` |
| `PROJECT_DIR` | `/var/www/max-abit-bot` |
| `DOCKER_BACKEND_IMAGE` | переменная `DOCKER_BACKEND_IMAGE` в `.env` |
| `ssl/` | `deploy/certs/` (`fullchain.pem`, `privkey.pem`) |
| `docker/db, logs, media, static` | каталоги создаются, но SQLite хранится в volume `app_data` (см. ниже) |

Важно про каталоги `docker/*`: приложение (Dockerfile) работает от пользователя `node` (uid 1000),
а платформенные каталоги принадлежат `www-data`. Если включать bind-mount БД
(`- ./docker/db:/app/dbdata`), каталог нужно отдать uid контейнера:

```bash
sudo chown -R 1000:1000 docker/db
```

Без этого SQLite не сможет писать в смонтированный каталог. По умолчанию в compose используется
именованный volume `app_data` — менять ничего не нужно.

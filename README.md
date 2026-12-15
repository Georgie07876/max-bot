# rinh-max-bot

Чат-помощник для студентов **РГЭУ (РИНХ)** в мессенджере **MAX** и веб-панель для редактирования контента и меню без перезапуска бота.

Один сервер NestJS одновременно:
- принимает события от MAX (команды, нажатия кнопок);
- отдаёт админ-панель и REST API для редакторов;
- хранит данные в SQLite и отдаёт health-check `/health` для мониторинга;
- хранит сессии админки в SQLite (переживают рестарт), без Redis.

## Быстрый старт

### Требования

- Node.js 20+
- Токен бота MAX (`BOT_TOKEN`)

### Установка

```bash
cp .env.example .env
```

Заполните в `.env` как минимум:

| Переменная | Назначение |
|------------|------------|
| `BOT_TOKEN` | Токен бота в MAX |
| `SESSION_SECRET` | Секрет для cookie-сессий админки (длинная случайная строка) |
| `SUPER_ADMIN_PASSWORD` | Пароль суперадмина (логин по умолчанию `superadmin`) |
| `DATABASE_URL` | Например `file:./dev.db` |
| `PORT` | HTTP-порт (по умолчанию `3000`) |

```bash
npm install
npm run db:setup          # migrate + seed
npm run admin:build       # сборка Vue-панели
npm run start:dev         # prestart: nest build + copy admin-ui
```

- Бот в MAX: команда `/start`
- Админка: `http://localhost:<PORT>/admin` (логин: `superadmin` или пользователь из БД после seed)
- Health-check: `http://localhost:<PORT>/health`

## Основные команды

| Команда | Назначение |
|---------|------------|
| `npm run start:dev` | Разработка: сборка + watch Nest |
| `npm run build` | Production-сборка (backend + admin-ui) |
| `npm run start:prod` | Запуск `node dist/main.js` |
| `npm run admin:build` | Собрать Vue-панель (`admin-ui/dist`) |
| `npm run admin:dev` | Vite dev-сервер панели (:5173, proxy на backend) |
| `npm run copy:admin-ui` | Скопировать `admin-ui/dist` → `dist/admin-ui` |
| `npm run db:migrate` | Применить миграции Prisma |
| `npm run db:seed` | Импорт из `data/*.json` (только seed, не runtime) |
| `npm run db:setup` | `migrate` + `seed` |
| `npm run db:backup` | WAL-safe бэкап SQLite (retention по `BACKUP_KEEP_DAYS`) |
| `npm test` | Unit-тесты (Jest) |

## Docker (production)

```bash
docker compose up -d --build
```

При старте: `prisma migrate deploy` → seed если БД пуста → `node dist/main.js`.  
SQLite хранится в volume `app_data`. Контейнер отдаёт `/health` и имеет Docker healthcheck.

Перед запуском создайте `.env` по образцу `.env.example` — compose читает его через `env_file`.
При деплое за HTTPS-прокси оставляйте `COOKIE_SECURE` пустым (secure-cookie включаются автоматически);
если TLS нет и приложение доступно по HTTP — укажите `COOKIE_SECURE=false`, иначе вход в админку не сработает.

### HTTPS через nginx (профиль `tls`)

```bash
sh deploy/gen-self-signed-cert.sh          # самоподписанный сертификат для теста
docker compose --profile tls up -d --build # nginx 80/443 → app:3000
```

Production-сертификат (Let's Encrypt), закрытие прямого порта приложения и детали — в
**[deploy/README.md](./deploy/README.md)**.

### Бэкапы БД

```bash
npm run db:backup                                     # локально
docker compose exec -T app node scripts/backup-db.js  # в контейнере
```

Копии пишутся в `<каталог БД>/backups` (в Docker — `/app/dbdata/backups`), старые удаляются
по `BACKUP_KEEP_DAYS` (по умолчанию 14 дней). Пример crontab — в `deploy/README.md`.

Сессии админки хранятся в SQLite (`sessions.db` рядом с БД) и переживают рестарт контейнера.

## Импорт начальных данных

Единственная точка импорта JSON — **`npm run db:seed`**:

| Файл | Таблицы |
|------|---------|
| `data/admins.json` | `Admin` |
| `data/content.json` | `ContentBlock` |
| `data/menus.json` | `MenuPage`, `MenuButton` |
| *(нет `menus.json`)* | `getDefaultMenus()` в коде |

> `passwordHash` в `admins.json` должен быть **bcrypt** (`$2a$…/$2b$…`). Записи с другим форматом
> seed пропускает с предупреждением — таких администраторов создавайте через панель.

В **runtime** приложение читает и пишет только **SQLite через Prisma**, не JSON на диске.

## Структура репозитория

```
src/
  bot/          # MAX-бот: launcher, логика ответов, меню
  admin/        # HTTP: админка, API, guards
  content/      # Текстовые блоки + аудит
  session/      # SQLite-хранилище cookie-сессий
  prisma/       # Seed, PrismaService
admin-ui/       # Vue 3 SPA (Vite)
prisma/         # schema, migrations
data/           # JSON только для seed
scripts/        # backup-db.js
deploy/         # nginx-конфиг, TLS, инструкции
```

Слои: **Controller / BotLauncher → Service → Repository → Prisma → SQLite**.

## Подробная документация

Полное описание архитектуры, данных, БД, нагрузки и обоснование решений — в файле **[docs/PROJECT.md](./docs/PROJECT.md)** (аудит, стек, сценарии для новичка, ER-схема, масштабирование).

## Лицензия

UNLICENSED (частный / учебный проект).

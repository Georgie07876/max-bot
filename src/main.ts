import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe, Logger } from '@nestjs/common';
import session from 'express-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import * as path from 'path';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { resolveAdminUiDir } from './admin/admin-ui.paths';
import {
  SqliteSessionStore,
  resolveSessionDbPath,
} from './session/sqlite-session-store';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** Secure-cookie по умолчанию включены в production; можно переопределить COOKIE_SECURE. */
function isCookieSecure(isProduction: boolean): boolean {
  const flag = process.env.COOKIE_SECURE;
  if (flag === undefined || flag === '') return isProduction;
  return flag === 'true';
}

/** Проверка обязательных переменных окружения: в production падаем сразу. */
function validateEnv(logger: Logger, isProduction: boolean): void {
  const required = ['BOT_TOKEN', 'SESSION_SECRET', 'SUPER_ADMIN_PASSWORD'];
  if (isProduction) {
    // Без явного пути контейнер попытается писать в /app/dev.db (нет прав).
    required.push('DATABASE_URL');
  }
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length === 0) return;

  const message = `Не заданы переменные окружения: ${missing.join(', ')}`;
  if (isProduction) {
    logger.error(`${message}. Остановка приложения.`);
    throw new Error(message);
  }
  logger.warn(
    `${message}. Для локальной разработки используются небезопасные значения по умолчанию.`,
  );
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const isProduction = process.env.NODE_ENV === 'production';

  validateEnv(logger, isProduction);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();

  const cookieSecure = isCookieSecure(isProduction);
  if (cookieSecure) {
    // Приложение за reverse-proxy (nginx/traefik): реальный IP и протокол
    // нужны для secure-cookie и express-rate-limit.
    app.set('trust proxy', 1);
  }

  const adminUiDir = resolveAdminUiDir();
  app.useStaticAssets(path.join(adminUiDir, 'assets'), {
    prefix: '/admin/assets',
  });

  // ── БЕЗОПАСНОСТЬ: HTTP-заголовки ──────────────────────────────
  app.use(
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Vite собирает бандл отдельным файлом — inline-скрипты не нужны.
          scriptSrc: ["'self'"],
          // Vue-шаблоны используют inline style-атрибуты.
          styleSrc: ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );

  // ── RATE LIMITING: Защита от брутфорса ────────────────────────
  app.use(
    '/admin/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      message: { ok: false, error: 'Слишком много попыток. Попробуйте позже.' },
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  // ── СЕССИИ (SQLite: переживают перезапуск контейнера) ─────────
  const sessionSecret = process.env.SESSION_SECRET;
  const sessionStore = new SqliteSessionStore({ ttlMs: SESSION_TTL_MS });
  logger.log(`Хранилище сессий: SQLite (${resolveSessionDbPath()})`);
  process.once('SIGTERM', () => sessionStore.close());
  process.once('SIGINT', () => sessionStore.close());
  if (!sessionSecret) {
    logger.warn(
      'SESSION_SECRET не задан — используется небезопасное значение для разработки.',
    );
  }
  if (isProduction && !cookieSecure) {
    logger.warn(
      'COOKIE_SECURE=false: cookie сессии передаются без HTTPS. Используйте TLS-прокси.',
    );
  }

  app.use(
    session({
      store: sessionStore,
      secret: sessionSecret ?? 'CHANGE_ME_IN_PRODUCTION_' + String(Date.now()),
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: SESSION_TTL_MS,
        httpOnly: true,
        secure: cookieSecure,
        sameSite: 'lax',
      },
    }),
  );

  // ── ГЛОБАЛЬНАЯ ВАЛИДАЦИЯ ──────────────────────────────────────
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const port = parseInt(process.env.PORT ?? '3000', 10);
  await app.listen(port);
  logger.log(`Приложение запущено на порту ${port}`);
  logger.log(`Панель управления: http://localhost:${port}/admin`);
  logger.log(`Health-check: http://localhost:${port}/health`);
}

void bootstrap().catch((err: unknown) => {
  console.error('Критическая ошибка при запуске:', err);
  process.exit(1);
});

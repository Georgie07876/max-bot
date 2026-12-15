import * as fs from 'fs';
import * as path from 'path';
import session from 'express-session';
import Database from 'better-sqlite3';

interface StoredSessionRow {
  sess: string;
  expire: number;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

/** Файл сессий: SESSION_DB_PATH, иначе sessions.db рядом с БД приложения. */
export function resolveSessionDbPath(): string {
  const explicit = process.env.SESSION_DB_PATH;
  if (explicit) return path.resolve(explicit);

  const dbUrl = process.env.DATABASE_URL ?? 'file:./dev.db';
  const rawPath = dbUrl.startsWith('file:') ? dbUrl.slice('file:'.length) : dbUrl;
  return path.join(path.dirname(path.resolve(rawPath)), 'sessions.db');
}

function resolveExpire(sess: session.SessionData, ttlMs: number): number {
  const expires = sess.cookie?.expires;
  if (expires) {
    const time = expires instanceof Date ? expires.getTime() : new Date(expires).getTime();
    if (Number.isFinite(time)) return time;
  }
  return Date.now() + ttlMs;
}

/**
 * Хранилище cookie-сессий админки в SQLite (better-sqlite3).
 * Сессии переживают перезапуск контейнера; Redis не нужен.
 */
export class SqliteSessionStore extends session.Store {
  private readonly db: Database.Database;
  private readonly ttlMs: number;
  private readonly cleanupTimer: NodeJS.Timeout;
  private closed = false;

  constructor(
    options: {
      filename?: string;
      ttlMs?: number;
      cleanupIntervalMs?: number;
    } = {},
  ) {
    super();
    const filename = options.filename ?? resolveSessionDbPath();
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;

    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid    TEXT PRIMARY KEY,
        sess   TEXT NOT NULL,
        expire INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions (expire);
    `);

    this.cleanupTimer = setInterval(
      () => this.cleanup(),
      options.cleanupIntervalMs ?? CLEANUP_INTERVAL_MS,
    );
    this.cleanupTimer.unref();
  }

  override get(
    sid: string,
    callback: (err: unknown, session?: session.SessionData | null) => void,
  ): void {
    try {
      const row = this.db
        .prepare('SELECT sess, expire FROM sessions WHERE sid = ?')
        .get(sid) as StoredSessionRow | undefined;

      if (!row) {
        callback(null, null);
        return;
      }
      if (row.expire <= Date.now()) {
        this.destroy(sid, () => undefined);
        callback(null, null);
        return;
      }
      callback(null, JSON.parse(row.sess) as session.SessionData);
    } catch (e: unknown) {
      callback(e);
    }
  }

  override set(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    try {
      this.db
        .prepare(
          `INSERT INTO sessions (sid, sess, expire) VALUES (?, ?, ?)
           ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expire = excluded.expire`,
        )
        .run(sid, JSON.stringify(sess), resolveExpire(sess, this.ttlMs));
      callback?.();
    } catch (e: unknown) {
      callback?.(e);
    }
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    try {
      this.db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      callback?.();
    } catch (e: unknown) {
      callback?.(e);
    }
  }

  override touch(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    try {
      this.db
        .prepare('UPDATE sessions SET expire = ? WHERE sid = ?')
        .run(resolveExpire(sess, this.ttlMs), sid);
      callback?.();
    } catch (e: unknown) {
      callback?.(e);
    }
  }

  /** Останавливает таймер очистки и закрывает соединение. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.cleanupTimer);
    this.db.close();
  }

  private cleanup(): void {
    if (this.closed) return;
    try {
      this.db.prepare('DELETE FROM sessions WHERE expire <= ?').run(Date.now());
    } catch {
      // Очистка не должна ронять процесс.
    }
  }
}

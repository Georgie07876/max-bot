#!/usr/bin/env node
/**
 * WAL-safe бэкап SQLite через online backup API better-sqlite3.
 *
 * Использование:
 *   npm run db:backup
 *   DATABASE_URL=file:/app/dbdata/app.db BACKUP_KEEP_DAYS=30 node scripts/backup-db.js
 *
 * Каталог: BACKUP_DIR (по умолчанию <каталог БД>/backups).
 * Старые копии удаляются по BACKUP_KEEP_DAYS (по умолчанию 14 дней).
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

function resolveDbPath() {
  const url = process.env.DATABASE_URL || 'file:./dev.db';
  return path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
}

async function main() {
  const dbPath = resolveDbPath();
  if (!fs.existsSync(dbPath)) {
    console.error(`❌ База не найдена: ${dbPath}`);
    process.exit(1);
  }

  const backupDir = path.resolve(
    process.env.BACKUP_DIR || path.join(path.dirname(dbPath), 'backups'),
  );
  const keepDays = Number.parseInt(process.env.BACKUP_KEEP_DAYS || '14', 10);

  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backupDir, `app-${stamp}.db`);

  // sqlite3 online backup: корректно работает при WAL и активной записи.
  const db = new Database(dbPath);
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
  console.log(`✅ Бэкап создан: ${target}`);

  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of fs.readdirSync(backupDir)) {
    if (!name.endsWith('.db')) continue;
    const full = path.join(backupDir, name);
    if (fs.statSync(full).mtimeMs < cutoff) {
      fs.unlinkSync(full);
      removed += 1;
    }
  }
  if (removed > 0) {
    console.log(`🗑️  Удалено старых бэкапов: ${removed} (старше ${keepDays} дн.)`);
  }
}

main().catch((err) => {
  console.error('❌ Ошибка бэкапа:', err);
  process.exit(1);
});

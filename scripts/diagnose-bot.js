#!/usr/bin/env node
/**
 * Диагностика бота MAX: валиден ли токен, к какому боту он относится
 * и есть ли на сервере необработанные обновления (getUpdates).
 *
 * Запуск: node scripts/diagnose-bot.js
 */
require('dotenv').config({ quiet: true });

const BASE = process.env.MAX_API_URL || 'https://platform-api.max.ru';

async function call(path, params = {}) {
  const url = new URL(path, BASE);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  const started = Date.now();
  const res = await fetch(url, {
    headers: { Authorization: process.env.BOT_TOKEN || '' },
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, ms: Date.now() - started, data };
}

async function main() {
  const token = process.env.BOT_TOKEN || '';
  console.log(`Токен: ${token ? `${token.length} символов` : 'НЕ ЗАДАН'}`);
  console.log(`API:   ${BASE}\n`);

  if (!token) process.exit(1);

  console.log('1) GET /me — кто владелец токена');
  try {
    const me = await call('/me');
    console.log(`   статус ${me.status} за ${me.ms} мс`);
    if (me.status === 200) {
      console.log(
        `   бот: @${me.data.username} | имя: ${me.data.name} | id: ${me.data.user_id}`,
      );
    } else {
      console.log('   ответ:', JSON.stringify(me.data));
    }
  } catch (e) {
    console.log('   ОШИБКА СЕТИ:', e.message);
  }

  console.log('\n2) GET /updates?timeout=1 — есть ли необработанные события');
  try {
    const updates = await call('/updates', { timeout: 1, limit: 20 });
    console.log(`   статус ${updates.status} за ${updates.ms} мс`);
    if (updates.status === 200) {
      const list = updates.data.updates || [];
      console.log(`   обновлений: ${list.length} | marker: ${updates.data.marker}`);
      for (const u of list.slice(0, 10)) {
        const text =
          u.message?.body?.text ?? u.callback?.payload ?? '';
        console.log(
          `   - ${u.update_type} от ${u.user?.name ?? u.user?.user_id ?? '?'}: ${String(text).slice(0, 60)}`,
        );
      }
    } else {
      console.log('   ответ:', JSON.stringify(updates.data));
    }
  } catch (e) {
    console.log('   ОШИБКА СЕТИ:', e.message);
  }
}

main().catch((e) => {
  console.error('Ошибка диагностики:', e);
  process.exit(1);
});

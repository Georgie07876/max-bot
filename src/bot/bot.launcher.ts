import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { Bot, Context, Keyboard } from '@maxhub/max-bot-api';
import { BotService } from './bot.service';
import { ConfigService } from '@nestjs/config';

const RECONNECT_DELAY_MS = 3000;
const ERROR_RETRY_DELAY_MS = 15000;
const LONG_SESSION_MS = 60_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class BotLauncher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotLauncher.name);
  private bot: Bot<Context>;
  private stopped = false;

  constructor(
    private readonly botService: BotService,
    private readonly configService: ConfigService,
  ) {
    const token = this.configService.getOrThrow<string>('BOT_TOKEN');
    this.bot = new Bot<Context>(token);
  }

  private async sendWelcome(ctx: Context): Promise<void> {
    try {
      const userName = ctx.user?.name || ctx.user?.username || 'студент';

      const welcomeText = `👋 Привет, ${userName}!\n👨‍🎓 Я чат‑помощник для студентов РГЭУ (РИНХ). Готов помочь!`;
      const keyboard = await this.botService.getMainMenuKeyboard();

      await ctx.reply(welcomeText, {
        attachments: [Keyboard.inlineKeyboard(keyboard)],
        format: 'markdown',
      });
    } catch (err: unknown) {
      this.logger.error(
        `Ошибка приветствия: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  onModuleInit(): void {
    this.logger.log('Инициализация МАКС бота...');

    // SDK по умолчанию завершает процесс при ошибке обработчика — перехватываем.
    this.bot.catch((err: unknown) => {
      this.logger.error(
        `Необработанная ошибка обработчика: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    this.bot.use(async (ctx, next) => {
      this.logger.log(`Обновление: ${ctx.updateType}`);
      return next();
    });

    this.bot.command('start', async (ctx) => {
      await this.sendWelcome(ctx);
    });

    this.bot.on('bot_started', async (ctx) => {
      await this.sendWelcome(ctx);
    });

    this.bot.action(/.*/, async (ctx) => {
      try {
        const data = ctx.match ? ctx.match[0] : '';
        const userName = ctx.user?.name || ctx.user?.username || 'студент';
        if (!data) return;

        const response = await this.botService.handleCallback(data, userName);

        await ctx.answerOnCallback({
          message: {
            text: response.text,
            attachments: [
              Keyboard.inlineKeyboard(
                response.reply_markup?.inline_keyboard || [],
              ),
            ],
            format: 'markdown',
          },
        });
      } catch (err: unknown) {
        this.logger.error(
          `Ошибка action: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    void this.supervisePolling();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    try {
      this.bot.stop();
    } catch {
      // процесс завершается — игнорируем
    }
  }

  /**
   * В @maxhub/max-bot-api Polling.loop() при сетевой ошибке/429/5xx делает
   * return — long polling навсегда останавливается без исключения.
   * Поэтому держим супервизор: когда start() завершился (или упал),
   * сбрасываем внутренний флаг SDK через stop() и запускаем заново.
   */
  private async supervisePolling(): Promise<void> {
    let attempt = 0;

    while (!this.stopped) {
      attempt += 1;
      const startedAt = Date.now();
      let delayMs = RECONNECT_DELAY_MS;

      try {
        this.logger.log(
          attempt === 1
            ? 'Запуск long polling к API MAX...'
            : `Перезапуск long polling (попытка ${attempt})...`,
        );
        await this.bot.start();

        // start() завершается только когда цикл опроса остановился.
        if (Date.now() - startedAt > LONG_SESSION_MS) attempt = 0;
        if (!this.stopped) {
          this.logger.warn(
            'Long polling остановился (сетевой сбой/лимит API). Переподключение через 3 с...',
          );
        }
      } catch (err: unknown) {
        delayMs = Math.min(ERROR_RETRY_DELAY_MS * attempt, 60_000);
        this.logger.error(
          `Long polling упал: ${err instanceof Error ? err.message : String(err)}. Повтор через ${Math.round(delayMs / 1000)} с...`,
        );
      }

      if (this.stopped) break;

      // start() выставил pollingIsStarted=true; stop() сбрасывает его,
      // иначе следующий start() сразу вернётся и опрос не возобновится.
      try {
        this.bot.stop();
      } catch {
        // игнорируем
      }
      await sleep(delayMs);
    }

    this.logger.log('Long polling остановлен');
  }
}


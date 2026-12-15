import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const dbUrl = process.env.DATABASE_URL || 'file:./dev.db';
    const adapter = new PrismaBetterSqlite3({ url: dbUrl });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
    await this.configureSqlite();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Настройки SQLite под одновременную работу бота и админки:
   * WAL — чтение не блокируется записью, busy_timeout — ожидание вместо
   * мгновенной ошибки при конкурентной записи.
   */
  private async configureSqlite(): Promise<void> {
    try {
      await this.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
      await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
      await this.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
    } catch (e: unknown) {
      this.logger.warn(
        `Не удалось применить настройки SQLite: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
}

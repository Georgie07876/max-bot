import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { BotService } from './bot.service';
import { BotLauncher } from './bot.launcher';

@Module({
  imports: [ContentModule],
  providers: [BotService, BotLauncher],
  exports: [BotService],
})
export class BotModule {}

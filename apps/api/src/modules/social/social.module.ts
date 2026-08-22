import { Module } from '@nestjs/common';
import { SocialService } from './social.service.js';
import { SocialController } from './social.controller.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  providers: [SocialService],
  controllers: [SocialController],
  exports: [SocialService],
})
export class SocialModule {}

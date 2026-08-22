import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { TelegramLoginDto } from './dto/telegram-login.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('telegram')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: TelegramLoginDto) {
    const result = await this.authService.loginWithTelegram(loginDto.initData);
    return { data: result };
  }
}

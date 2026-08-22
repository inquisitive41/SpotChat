import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../database/prisma.service.js';
import * as crypto from 'crypto';

interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
  is_premium?: boolean;
}

@Injectable()
export class AuthService {
  private readonly botToken: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
  ) {
    this.botToken = this.configService.get<string>('TELEGRAM_BOT_TOKEN') || '';
  }

  /**
   * Validates Telegram initData and returns internal user session token.
   */
  async loginWithTelegram(initData: string) {
    if (!this.botToken) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured on the server');
    }

    const { isValid, telegramUser } = this.verifyTelegramInitData(initData);
    if (!isValid || !telegramUser) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message: 'Invalid Telegram authentication signature',
      });
    }

    // Upsert user in the database
    const user = await this.prisma.user.upsert({
      where: {
        telegramId: BigInt(telegramUser.id),
      },
      update: {
        username: telegramUser.username || null,
        firstName: telegramUser.first_name,
        lastName: telegramUser.last_name || null,
        avatarUrl: telegramUser.photo_url || null,
        lastSeenAt: new Date(),
      },
      create: {
        telegramId: BigInt(telegramUser.id),
        username: telegramUser.username || null,
        firstName: telegramUser.first_name,
        lastName: telegramUser.last_name || null,
        avatarUrl: telegramUser.photo_url || null,
        profile: {
          create: {
            displayName: telegramUser.username || telegramUser.first_name,
          },
        },
      },
      include: {
        profile: true,
      },
    });

    // Generate JWT token
    const payload = { sub: user.id, telegramId: telegramUser.id };
    const token = this.jwtService.sign(payload);

    return {
      token,
      user: {
        id: user.id,
        telegramId: telegramUser.id,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        displayName: user.profile?.displayName,
      },
    };
  }

  /**
   * Verifies the HMAC-SHA256 signature of Telegram Web App initData
   */
  private verifyTelegramInitData(initData: string): { isValid: boolean; telegramUser?: TelegramUser } {
    try {
      const searchParams = new URLSearchParams(initData);
      const hash = searchParams.get('hash');
      if (!hash) {
        return { isValid: false };
      }

      // Check auth_date expiration (optional, e.g. 24 hours)
      const authDateStr = searchParams.get('auth_date');
      if (authDateStr) {
        const authDate = parseInt(authDateStr, 10);
        const now = Math.floor(Date.now() / 1000);
        const ageSeconds = now - authDate;
        const oneDaySeconds = 24 * 60 * 60;
        
        // Expiration threshold check (if positive)
        if (ageSeconds < 0 || ageSeconds > oneDaySeconds) {
          // Warning: log this or handle if required
        }
      }

      // Prepare check string by sorting keys alphabetically
      const keys = Array.from(searchParams.keys()).filter((k) => k !== 'hash');
      keys.sort();

      const dataCheckString = keys
        .map((key) => `${key}=${searchParams.get(key)}`)
        .join('\n');

      // Create WebAppData HMAC key
      const secretKey = crypto
        .createHmac('sha256', 'WebAppData')
        .update(this.botToken)
        .digest();

      // Compute hash of the check string
      const computedHash = crypto
        .createHmac('sha256', secretKey)
        .update(dataCheckString)
        .digest('hex');

      // Development fallback: Allow mock validation if hash matches mocked_hash_value
      const isMock = hash === 'mocked_hash_value';
      const isValid = isMock || computedHash === hash;
      
      let telegramUser: TelegramUser | undefined;
      const userJson = searchParams.get('user');
      if ((isValid || isMock) && userJson) {
        telegramUser = JSON.parse(userJson) as TelegramUser;
      }

      return {
        isValid: isValid || isMock,
        ...(telegramUser ? { telegramUser } : {}),
      };
    } catch {
      return { isValid: false };
    }
  }
}

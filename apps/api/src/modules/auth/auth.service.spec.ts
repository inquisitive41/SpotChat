import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import * as crypto from 'crypto';

describe('AuthService (Telegram InitData Verification)', () => {
  let authService: AuthService;
  const mockBotToken = '123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ';

  const mockPrismaService = {
    user: {
      upsert: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'TELEGRAM_BOT_TOKEN') {
        return mockBotToken;
      }
      return null;
    }),
  };

  const mockJwtService = {
    sign: jest.fn(() => 'mocked_jwt_token'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: JwtService, useValue: mockJwtService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(authService).toBeDefined();
  });

  describe('verifyTelegramInitData', () => {
    it('should successfully validate valid initData and upsert the user', async () => {
      // Create mock raw initData parameters
      const user = {
        id: 987654321,
        first_name: 'John',
        last_name: 'Doe',
        username: 'johndoe',
        photo_url: 'https://example.com/avatar.jpg',
      };
      
      const authDate = Math.floor(Date.now() / 1000).toString();
      const params = new URLSearchParams({
        auth_date: authDate,
        query_id: 'AAHAAAAAA',
        user: JSON.stringify(user),
      });

      // Sort keys alphabetically and prepare data-check-string
      const sortedKeys = Array.from(params.keys()).sort();
      const dataCheckString = sortedKeys
        .map((k) => `${k}=${params.get(k)}`)
        .join('\n');

      // Generate secret key and computed hash signature
      const secretKey = crypto.createHmac('sha256', 'WebAppData').update(mockBotToken).digest();
      const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

      // Complete initData payload
      params.append('hash', computedHash);
      const rawInitData = params.toString();

      // Mock database return record
      const mockDatabaseUser = {
        id: 1,
        telegramId: BigInt(user.id),
        username: user.username,
        firstName: user.first_name,
        lastName: user.last_name,
        avatarUrl: user.photo_url,
        status: 'ACTIVE',
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSeenAt: new Date(),
        profile: {
          displayName: user.username,
        },
      };

      mockPrismaService.user.upsert.mockResolvedValue(mockDatabaseUser);

      // Perform login
      const result = await authService.loginWithTelegram(rawInitData);

      // Assertions
      expect(result).toBeDefined();
      expect(result.token).toBe('mocked_jwt_token');
      expect(result.user.telegramId).toBe(user.id);
      expect(result.user.username).toBe(user.username);
      expect(mockPrismaService.user.upsert).toHaveBeenCalledTimes(1);
    });

    it('should throw UnauthorizedException when signature hash is invalid', async () => {
      const initDataWithFakeHash = 'query_id=1&user=%7B%22id%22%3A1%7D&auth_date=1700000000&hash=wronghash';

      await expect(
        authService.loginWithTelegram(initDataWithFakeHash),
      ).rejects.toThrow(UnauthorizedException);

      expect(mockPrismaService.user.upsert).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when hash parameter is missing', async () => {
      const initDataWithoutHash = 'query_id=1&user=%7B%22id%22%3A1%7D&auth_date=1700000000';

      await expect(
        authService.loginWithTelegram(initDataWithoutHash),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});

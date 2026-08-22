import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';
import { User, Profile } from '@prisma/client';

type UserWithProfile = User & { profile: Profile | null };

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  @Get('me')
  async getMe(@GetUser() user: UserWithProfile) {
    // Return formatted user info inside standard envelope
    return {
      data: {
        id: user.id,
        telegramId: user.telegramId,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        status: user.status,
        createdAt: user.createdAt,
        lastSeenAt: user.lastSeenAt,
        profile: user.profile
          ? {
              displayName: user.profile.displayName,
              bio: user.profile.bio,
              birthDate: user.profile.birthDate,
              country: user.profile.country,
              city: user.profile.city,
              locationVisibility: user.profile.locationVisibility,
              isVisible: user.profile.isVisible,
            }
          : null,
      },
    };
  }
}

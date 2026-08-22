import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { CreateReportDto } from './dto/create-report.dto.js';

@Injectable()
export class SocialService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Add or remove a user from favorites.
   */
  async toggleFavorite(userId: number, targetUserId: number) {
    if (userId === targetUserId) {
      throw new BadRequestException('You cannot add yourself to favorites');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser || targetUser.status === 'DELETED') {
      throw new NotFoundException('Target user not found');
    }

    const existing = await this.prisma.favorite.findUnique({
      where: {
        userId_targetUserId: { userId, targetUserId },
      },
    });

    if (existing) {
      await this.prisma.favorite.delete({
        where: { id: existing.id },
      });
      return { data: { isFavorite: false } };
    } else {
      await this.prisma.favorite.create({
        data: { userId, targetUserId },
      });
      return { data: { isFavorite: true } };
    }
  }

  /**
   * Get all favorited users for the current user.
   */
  async getFavorites(userId: number) {
    const list = await this.prisma.favorite.findMany({
      where: { userId },
      include: {
        targetUser: {
          include: {
            profile: true,
            locations: {
              orderBy: { recordedAt: 'desc' },
              take: 1,
            },
          },
        },
      },
    });

    // Format output
    const formatted = list.map((f: any) => {
      const u = f.targetUser;
      const latestLocation = u.locations[0];

      return {
        id: u.id,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        avatarUrl: u.avatarUrl,
        displayName: u.profile?.displayName || u.firstName,
        bio: u.profile?.bio,
        country: u.profile?.country,
        city: u.profile?.city,
        locationVisibility: u.profile?.locationVisibility || 'HIDDEN',
        // Return location info if available (simplified for listing, exact coords not exposed unless EXACT)
        latitude: latestLocation ? latestLocation.latitude : null,
        longitude: latestLocation ? latestLocation.longitude : null,
      };
    });

    return { data: formatted };
  }

  /**
   * Block a user. Mutual favorites will be automatically removed.
   */
  async blockUser(userId: number, blockedUserId: number) {
    if (userId === blockedUserId) {
      throw new BadRequestException('You cannot block yourself');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: blockedUserId },
    });

    if (!targetUser) {
      throw new NotFoundException('User to block not found');
    }

    // Run block and favorites cleanup in transaction
    await this.prisma.$transaction(async (tx: any) => {
      // 1. Upsert block record
      await tx.block.upsert({
        where: {
          userId_blockedUserId: { userId, blockedUserId },
        },
        update: {},
        create: { userId, blockedUserId },
      });

      // 2. Remove favorites in both directions
      await tx.favorite.deleteMany({
        where: {
          OR: [
            { userId, targetUserId: blockedUserId },
            { userId: blockedUserId, targetUserId: userId },
          ],
        },
      });
    });

    return { data: { blocked: true } };
  }

  /**
   * Unblock a user.
   */
  async unblockUser(userId: number, blockedUserId: number) {
    const existing = await this.prisma.block.findUnique({
      where: {
        userId_blockedUserId: { userId, blockedUserId },
      },
    });

    if (!existing) {
      throw new NotFoundException('Block record not found');
    }

    await this.prisma.block.delete({
      where: { id: existing.id },
    });

    return { data: { blocked: false } };
  }

  /**
   * File a report against a user.
   */
  async createReport(reporterId: number, dto: CreateReportDto) {
    const { targetUserId, reason, comment } = dto;

    if (reporterId === targetUserId) {
      throw new BadRequestException('You cannot report yourself');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundException('Target user not found');
    }

    const report = await this.prisma.report.create({
      data: {
        reporterId,
        targetUserId,
        reason,
        comment: comment || null,
      },
    });

    return {
      data: {
        id: report.id,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
      },
    };
  }
}

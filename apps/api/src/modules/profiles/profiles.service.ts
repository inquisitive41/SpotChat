import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Get directories / lists of languages, goals, interests.
   */
  async getLanguages() {
    const list = await this.prisma.language.findMany({
      orderBy: { name: 'asc' },
    });
    return { data: list };
  }

  async getGoals() {
    const list = await this.prisma.goal.findMany({
      orderBy: { name: 'asc' },
    });
    return { data: list };
  }

  async getInterests() {
    const list = await this.prisma.interest.findMany({
      orderBy: { name: 'asc' },
    });
    return { data: list };
  }

  /**
   * Update the user profile and its associations (languages, interests, goals).
   */
  async updateProfile(userId: number, dto: UpdateProfileDto) {
    // Check if user and profile exist
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
    });

    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Profile not found for this user',
      });
    }

    const {
      displayName,
      bio,
      birthDate,
      country,
      city,
      locationVisibility,
      languageIds,
      interestIds,
      goalIds,
    } = dto;

    // Use Prisma transaction to guarantee atomic updates
    const updatedProfile = await this.prisma.$transaction(async (tx: any) => {
      // 1. Update basic profile info
      await tx.profile.update({
        where: { userId },
        data: {
          displayName: displayName !== undefined ? displayName : undefined,
          bio: bio !== undefined ? bio : undefined,
          birthDate: birthDate !== undefined ? (birthDate ? new Date(birthDate) : null) : undefined,
          country: country !== undefined ? country : undefined,
          city: city !== undefined ? city : undefined,
          locationVisibility: locationVisibility !== undefined ? locationVisibility : undefined,
        },
      });

      const profileId = profile.id;

      // 2. Sync Languages if provided
      if (languageIds !== undefined) {
        // Clear existing
        await tx.profileLanguage.deleteMany({
          where: { profileId },
        });

        // Insert new ones
        if (languageIds.length > 0) {
          await tx.profileLanguage.createMany({
            data: languageIds.map((langId) => ({
              profileId,
              languageId: langId,
            })),
          });
        }
      }

      // 3. Sync Interests if provided
      if (interestIds !== undefined) {
        // Clear existing
        await tx.profileInterest.deleteMany({
          where: { profileId },
        });

        // Insert new ones
        if (interestIds.length > 0) {
          await tx.profileInterest.createMany({
            data: interestIds.map((intId) => ({
              profileId,
              interestId: intId,
            })),
          });
        }
      }

      // 4. Sync Goals if provided
      if (goalIds !== undefined) {
        // Clear existing
        await tx.profileGoal.deleteMany({
          where: { profileId },
        });

        // Insert new ones
        if (goalIds.length > 0) {
          await tx.profileGoal.createMany({
            data: goalIds.map((gId) => ({
              profileId,
              goalId: gId,
            })),
          });
        }
      }

      // Fetch the full updated profile with relation links
      return tx.profile.findUnique({
        where: { id: profileId },
        include: {
          languages: {
            include: { language: true },
          },
          interests: {
            include: { interest: true },
          },
          goals: {
            include: { goal: true },
          },
        },
      });
    });

    return {
      data: {
        id: updatedProfile?.id,
        userId: updatedProfile?.userId,
        displayName: updatedProfile?.displayName,
        bio: updatedProfile?.bio,
        birthDate: updatedProfile?.birthDate,
        country: updatedProfile?.country,
        city: updatedProfile?.city,
        locationVisibility: updatedProfile?.locationVisibility,
        isVisible: updatedProfile?.isVisible,
        createdAt: updatedProfile?.createdAt,
        updatedAt: updatedProfile?.updatedAt,
        languages: updatedProfile?.languages.map((l: any) => ({
          id: l.language.id,
          code: l.language.code,
          name: l.language.name,
        })),
        interests: updatedProfile?.interests.map((i: any) => ({
          id: i.interest.id,
          name: i.interest.name,
          category: i.interest.category,
        })),
        goals: updatedProfile?.goals.map((g: any) => ({
          id: g.goal.id,
          code: g.goal.code,
          name: g.goal.name,
        })),
      },
    };
  }
}

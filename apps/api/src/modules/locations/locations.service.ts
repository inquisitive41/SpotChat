import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service.js';
import { UpdateLocationDto } from './dto/update-location.dto.js';
import { UpdateLocationSettingsDto } from './dto/update-location-settings.dto.js';

@Injectable()
export class LocationsService {
  private readonly updateIntervalSeconds: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.updateIntervalSeconds = this.configService.get<number>('LOCATION_UPDATE_INTERVAL_SECONDS') || 60;
  }

  /**
   * Records a user's location, enforcing a rate limit to prevent spam.
   */
  async updateLocation(userId: number, dto: UpdateLocationDto) {
    const { latitude, longitude, accuracy, source } = dto;

    // Enforce location update frequency limits
    const lastLocation = await this.prisma.location.findFirst({
      where: { userId },
      orderBy: { recordedAt: 'desc' },
    });

    if (lastLocation) {
      const now = Date.now();
      const elapsedSeconds = (now - lastLocation.recordedAt.getTime()) / 1000;

      if (elapsedSeconds < this.updateIntervalSeconds) {
        throw new HttpException(
          {
            error: {
              code: 'LOCATION_UPDATE_TOO_FREQUENT',
              message: `You can only update your location once every ${this.updateIntervalSeconds} seconds.`,
            },
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // Insert location (database trigger updates the geom column)
    const newLocation = await this.prisma.location.create({
      data: {
        userId,
        latitude,
        longitude,
        accuracy: accuracy || null,
        source: source || 'GPS',
      },
    });

    return {
      data: {
        id: newLocation.id,
        latitude: newLocation.latitude,
        longitude: newLocation.longitude,
        accuracy: newLocation.accuracy,
        recordedAt: newLocation.recordedAt,
      },
    };
  }

  /**
   * Update geolocation visibility and background tracking settings.
   */
  async updateSettings(userId: number, dto: UpdateLocationSettingsDto) {
    const { locationVisibility, trackingEnabled, trackingInterval } = dto;

    // Fetch existing profile to check transition of trackingEnabled
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
    });

    if (!profile) {
      throw new HttpException('Profile not found', HttpStatus.NOT_FOUND);
    }

    const dataToUpdate: any = {};
    if (locationVisibility !== undefined) {
      dataToUpdate.locationVisibility = locationVisibility;
    }
    if (trackingInterval !== undefined) {
      dataToUpdate.trackingInterval = trackingInterval;
    }

    if (trackingEnabled !== undefined) {
      dataToUpdate.trackingEnabled = trackingEnabled;
      if (trackingEnabled && !profile.trackingEnabled) {
        dataToUpdate.trackingStartedAt = new Date();
      } else if (!trackingEnabled && profile.trackingEnabled) {
        dataToUpdate.trackingStoppedAt = new Date();
      }
    }

    const updatedProfile = await this.prisma.profile.update({
      where: { userId },
      data: dataToUpdate,
    });

    return {
      data: {
        locationVisibility: updatedProfile.locationVisibility,
        trackingEnabled: updatedProfile.trackingEnabled,
        trackingInterval: updatedProfile.trackingInterval,
        trackingStartedAt: updatedProfile.trackingStartedAt,
        trackingStoppedAt: updatedProfile.trackingStoppedAt,
      },
    };
  }

  /**
   * Complete wipe of a user's location coordinates history.
   */
  async deleteLocationHistory(userId: number) {
    await this.prisma.location.deleteMany({
      where: { userId },
    });

    return { data: { deleted: true } };
  }
}

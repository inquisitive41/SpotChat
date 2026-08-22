import { Test, TestingModule } from '@nestjs/testing';
import { LocationsService } from './locations.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import { HttpException, HttpStatus } from '@nestjs/common';
import { LocationVisibility } from '@prisma/client';

describe('LocationsService (Tracking & Settings)', () => {
  let service: LocationsService;

  const mockPrismaService = {
    location: {
      findFirst: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
    },
    profile: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'LOCATION_UPDATE_INTERVAL_SECONDS') {
        return 60;
      }
      return null;
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LocationsService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<LocationsService>(LocationsService);
  });

  describe('updateSettings', () => {
    it('should throw NotFoundException if profile does not exist', async () => {
      mockPrismaService.profile.findUnique.mockResolvedValue(null);

      await expect(
        service.updateSettings(1, { trackingEnabled: true }),
      ).rejects.toThrow(HttpException);
    });

    it('should successfully update tracking settings and set timestamps', async () => {
      mockPrismaService.profile.findUnique.mockResolvedValue({
        id: 100,
        userId: 1,
        trackingEnabled: false,
      });

      mockPrismaService.profile.update.mockResolvedValue({
        userId: 1,
        locationVisibility: LocationVisibility.EXACT,
        trackingEnabled: true,
        trackingInterval: 300,
        trackingStartedAt: new Date(),
        trackingStoppedAt: null,
      });

      const result = await service.updateSettings(1, {
        locationVisibility: LocationVisibility.EXACT,
        trackingEnabled: true,
        trackingInterval: 300,
      });

      expect(result.data.locationVisibility).toBe(LocationVisibility.EXACT);
      expect(result.data.trackingEnabled).toBe(true);
      expect(mockPrismaService.profile.update).toHaveBeenCalled();
    });
  });

  describe('deleteLocationHistory', () => {
    it('should wipe coordinates history from location database', async () => {
      mockPrismaService.location.deleteMany.mockResolvedValue({ count: 5 });

      const result = await service.deleteLocationHistory(1);
      expect(result.data.deleted).toBe(true);
      expect(mockPrismaService.location.deleteMany).toHaveBeenCalled();
    });
  });
});

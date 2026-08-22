import { Test, TestingModule } from '@nestjs/testing';
import { ProfilesService } from './profiles.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { NotFoundException } from '@nestjs/common';
import { LocationVisibility } from '@prisma/client';

describe('ProfilesService', () => {
  let service: ProfilesService;

  const mockPrismaService = {
    language: { findMany: jest.fn() },
    goal: { findMany: jest.fn() },
    interest: { findMany: jest.fn() },
    profile: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    profileLanguage: { deleteMany: jest.fn(), createMany: jest.fn() },
    profileInterest: { deleteMany: jest.fn(), createMany: jest.fn() },
    profileGoal: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn((callback) => callback(mockPrismaService)),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProfilesService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<ProfilesService>(ProfilesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getLanguages', () => {
    it('should return languages list', async () => {
      const mockLangs = [{ id: 1, code: 'en', name: 'English' }];
      mockPrismaService.language.findMany.mockResolvedValue(mockLangs);

      const result = await service.getLanguages();
      expect(result).toEqual({ data: mockLangs });
      expect(mockPrismaService.language.findMany).toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('should throw NotFoundException if profile does not exist', async () => {
      mockPrismaService.profile.findUnique.mockResolvedValue(null);

      await expect(
        service.updateProfile(1, { displayName: 'Alex' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should successfully update profile values', async () => {
      const mockProfile = { id: 10, userId: 1, displayName: 'Old Name' };
      mockPrismaService.profile.findUnique.mockResolvedValueOnce(mockProfile);

      const updatedRecord = {
        id: 10,
        userId: 1,
        displayName: 'New Name',
        bio: 'Hello',
        birthDate: null,
        country: 'Russia',
        city: 'Moscow',
        locationVisibility: LocationVisibility.EXACT,
        isVisible: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        languages: [],
        interests: [],
        goals: [],
      };

      mockPrismaService.profile.update.mockResolvedValue(updatedRecord);
      mockPrismaService.profile.findUnique.mockResolvedValueOnce(updatedRecord);

      const result = await service.updateProfile(1, {
        displayName: 'New Name',
        bio: 'Hello',
        country: 'Russia',
        city: 'Moscow',
        locationVisibility: LocationVisibility.EXACT,
      });

      expect(result).toBeDefined();
      expect(result.data.displayName).toBe('New Name');
      expect(result.data.city).toBe('Moscow');
      expect(mockPrismaService.profile.update).toHaveBeenCalled();
    });
  });
});

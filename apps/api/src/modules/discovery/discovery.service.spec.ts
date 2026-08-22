import { Test, TestingModule } from '@nestjs/testing';
import { DiscoveryService } from './discovery.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { ConfigService } from '@nestjs/config';

describe('DiscoveryService (Nearby Scoring & Viewport)', () => {
  let service: DiscoveryService;

  const mockPrismaService = {
    $queryRaw: jest.fn(),
    profile: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'ONLINE_THRESHOLD_SECONDS') {
        return 300;
      }
      return null;
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DiscoveryService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<DiscoveryService>(DiscoveryService);
  });

  describe('findUsersInViewport', () => {
    it('should query and return users in viewport, preserving exact coords', async () => {
      const mockLocations = [
        {
          id: 101,
          userId: 2,
          latitude: 55.7558,
          longitude: 37.6173,
          recordedAt: new Date(),
          displayName: 'Jane Doe',
          bio: 'Traveling the world',
          locationVisibility: 'EXACT',
          username: 'janedoe',
          avatarUrl: 'https://example.com/avatar2.jpg',
        },
      ];

      mockPrismaService.$queryRaw.mockResolvedValue(mockLocations);

      const result = await service.findUsersInViewport(1, {
        west: 37.0,
        south: 55.0,
        east: 38.0,
        north: 56.0,
      });

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].latitude).toBe(55.7558);
    });
  });

  describe('findNearbyUsers', () => {
    it('should properly score and rank candidates based on profile parameters', async () => {
      // 1. Current user profile settings
      mockPrismaService.profile.findUnique.mockResolvedValue({
        id: 1,
        userId: 1,
        displayName: 'My Profile',
        city: 'Moscow',
        country: 'Russia',
        languages: [{ languageId: 10 }], // Russian
        interests: [{ interestId: 20 }], // travel
        goals: [{ goalId: 30 }],         // friendship
      });

      // 2. Candidate raw query coordinates
      const mockCandidates = [
        {
          id: 50,
          userId: 2,
          latitude: 55.7558,
          longitude: 37.6173,
          recordedAt: new Date(),
          distance: 1200, // 1.2km
          profileId: 2,
          displayName: 'Match User',
          bio: 'Likes travel',
          birthDate: null,
          country: 'Russia',
          city: 'Moscow',
          locationVisibility: 'EXACT',
          username: 'matchuser',
          avatarUrl: null,
          lastSeenAt: new Date(), // online
        },
      ];

      mockPrismaService.$queryRaw.mockResolvedValue(mockCandidates);

      // 3. Candidate relations
      mockPrismaService.profile.findMany.mockResolvedValue([
        {
          id: 2,
          userId: 2,
          languages: [{ languageId: 10, language: { id: 10, name: 'Russian' } }], // Russian (Match +20)
          interests: [{ interestId: 20, interest: { id: 20, name: 'travel' } }], // travel (Match +10)
          goals: [{ goalId: 30, goal: { id: 30, name: 'friendship' } }],        // friendship (Match +15)
        },
      ]);

      const result = await service.findNearbyUsers(1, {
        latitude: 55.7558,
        longitude: 37.6173,
        radius: 5,
        limit: 10,
        offset: 0,
      });

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(1);
      const user = result.data[0];

      // Score details:
      // Same City: +30
      // Common Lang: +20
      // Common Interest: +10
      // Common Goal: +15
      // Online: +10
      // Nearby (<10km): +5
      // Total: 30 + 20 + 10 + 15 + 10 + 5 = 90
      expect(user.score).toBe(90);
      expect(user.isOnline).toBe(true);
      expect(user.distance).toBe(1200);
    });
  });
});

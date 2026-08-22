import { Test, TestingModule } from '@nestjs/testing';
import { SocialService } from './social.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { ReportReason } from '@prisma/client';

describe('SocialService', () => {
  let service: SocialService;

  const mockPrismaService = {
    user: { findUnique: jest.fn() },
    favorite: { findUnique: jest.fn(), create: jest.fn(), delete: jest.fn(), findMany: jest.fn() },
    block: { findUnique: jest.fn(), upsert: jest.fn(), delete: jest.fn() },
    report: { create: jest.fn() },
    $transaction: jest.fn((callback) => callback(mockPrismaService)),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SocialService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<SocialService>(SocialService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('toggleFavorite', () => {
    it('should throw BadRequestException if user adds themselves', async () => {
      await expect(service.toggleFavorite(1, 1)).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if target user does not exist', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);
      await expect(service.toggleFavorite(1, 2)).rejects.toThrow(NotFoundException);
    });

    it('should add to favorites if not already favorited', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2, status: 'ACTIVE' });
      mockPrismaService.favorite.findUnique.mockResolvedValue(null);

      const result = await service.toggleFavorite(1, 2);
      expect(result.data.isFavorite).toBe(true);
      expect(mockPrismaService.favorite.create).toHaveBeenCalled();
    });

    it('should remove from favorites if already favorited', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2, status: 'ACTIVE' });
      mockPrismaService.favorite.findUnique.mockResolvedValue({ id: 100, userId: 1, targetUserId: 2 });

      const result = await service.toggleFavorite(1, 2);
      expect(result.data.isFavorite).toBe(false);
      expect(mockPrismaService.favorite.delete).toHaveBeenCalled();
    });
  });

  describe('blockUser', () => {
    it('should block user and delete mutual favorites in transaction', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2 });
      mockPrismaService.favorite.deleteMany = jest.fn().mockResolvedValue({ count: 1 });

      const result = await service.blockUser(1, 2);
      expect(result.data.blocked).toBe(true);
      expect(mockPrismaService.block.upsert).toHaveBeenCalled();
      expect(mockPrismaService.favorite.deleteMany).toHaveBeenCalled();
    });
  });

  describe('createReport', () => {
    it('should successfully submit report', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2 });
      mockPrismaService.report.create.mockResolvedValue({
        id: 55,
        reason: ReportReason.SPAM,
        status: 'PENDING',
        createdAt: new Date(),
      });

      const result = await service.createReport(1, {
        targetUserId: 2,
        reason: ReportReason.SPAM,
        comment: 'Spam messages',
      });

      expect(result.data.id).toBe(55);
      expect(result.data.reason).toBe(ReportReason.SPAM);
      expect(mockPrismaService.report.create).toHaveBeenCalled();
    });
  });
});

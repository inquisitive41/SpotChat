import { Test, TestingModule } from '@nestjs/testing';
import { ChatsService } from './chats.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';

describe('ChatsService', () => {
  let service: ChatsService;

  const mockPrismaService = {
    user: { findUnique: jest.fn() },
    conversation: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    conversationParticipant: { findUnique: jest.fn(), createMany: jest.fn() },
    block: { findFirst: jest.fn() },
    message: { findMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn((callback) => callback(mockPrismaService)),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatsService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<ChatsService>(ChatsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createConversation', () => {
    it('should throw BadRequestException if target user is self', async () => {
      await expect(service.createConversation(1, 1)).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if target user does not exist', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);
      await expect(service.createConversation(1, 2)).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if user is blocked by target', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2, status: 'ACTIVE' });
      mockPrismaService.block.findFirst.mockResolvedValue({ id: 99, userId: 2, blockedUserId: 1 });

      await expect(service.createConversation(1, 2)).rejects.toThrow(ForbiddenException);
    });

    it('should return existing conversation if already exists', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2, status: 'ACTIVE' });
      mockPrismaService.block.findFirst.mockResolvedValue(null);
      mockPrismaService.conversation.findFirst.mockResolvedValue({ id: 200 });

      const result = await service.createConversation(1, 2);
      expect(result.data.id).toBe(200);
      expect(mockPrismaService.conversation.create).not.toHaveBeenCalled();
    });

    it('should create new conversation if none exists', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({ id: 2, status: 'ACTIVE' });
      mockPrismaService.block.findFirst.mockResolvedValue(null);
      mockPrismaService.conversation.findFirst.mockResolvedValue(null);
      mockPrismaService.conversation.create.mockResolvedValue({ id: 201 });

      const result = await service.createConversation(1, 2);
      expect(result.data.id).toBe(201);
      expect(mockPrismaService.conversation.create).toHaveBeenCalled();
    });
  });

  describe('getMessages', () => {
    it('should throw ForbiddenException if current user is not participant (IDOR guard)', async () => {
      mockPrismaService.conversationParticipant.findUnique.mockResolvedValue(null);

      await expect(service.getMessages(1, 99)).rejects.toThrow(ForbiddenException);
    });

    it('should return messages if user is a participant', async () => {
      mockPrismaService.conversationParticipant.findUnique.mockResolvedValue({ conversationId: 99, userId: 1 });
      const mockMsgs = [
        { id: 10, senderId: 2, text: 'Hello', createdAt: new Date(), readAt: null },
      ];
      mockPrismaService.message.findMany.mockResolvedValue(mockMsgs);

      const result = await service.getMessages(1, 99);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].text).toBe('Hello');
    });
  });

  describe('sendMessage', () => {
    it('should check block list before saving message', async () => {
      mockPrismaService.conversationParticipant.findUnique.mockResolvedValue({
        conversationId: 99,
        userId: 1,
        conversation: {
          participants: [
            { userId: 1 },
            { userId: 2 },
          ],
        },
      });

      // Blocked!
      mockPrismaService.block.findFirst.mockResolvedValue({ id: 88, userId: 2, blockedUserId: 1 });

      await expect(service.sendMessage(1, 99, 'Test msg')).rejects.toThrow(ForbiddenException);
    });
  });
});

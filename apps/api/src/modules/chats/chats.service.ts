import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Get list of conversations for the current user, sorted by last message/update.
   */
  async getConversations(userId: number) {
    const list = await this.prisma.conversation.findMany({
      where: {
        participants: {
          some: { userId },
        },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        participants: {
          include: {
            user: {
              include: { profile: true },
            },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    // Format output
    const formatted = list.map((c) => {
      const otherPart = c.participants.find((p) => p.userId !== userId);
      const otherUser = otherPart?.user;
      const lastMsg = c.messages[0];

      return {
        id: c.id,
        updatedAt: c.updatedAt,
        unreadCount: 0, // Placeholder for MVP
        lastMessage: lastMsg
          ? {
              id: lastMsg.id,
              text: lastMsg.text,
              senderId: lastMsg.senderId,
              createdAt: lastMsg.createdAt,
            }
          : null,
        recipient: otherUser
          ? {
              id: otherUser.id,
              username: otherUser.username,
              displayName: otherUser.profile?.displayName || otherUser.firstName,
              avatarUrl: otherUser.avatarUrl,
            }
          : null,
      };
    });

    return { data: formatted };
  }

  /**
   * Create or fetch existing conversation between current user and target user.
   */
  async createConversation(userId: number, targetUserId: number) {
    if (userId === targetUserId) {
      throw new BadRequestException('You cannot chat with yourself');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser || targetUser.status === 'DELETED') {
      throw new NotFoundException('Recipient user not found');
    }

    // Check mutual blocks
    const block = await this.prisma.block.findFirst({
      where: {
        OR: [
          { userId, blockedUserId: targetUserId },
          { userId: targetUserId, blockedUserId: userId },
        ],
      },
    });

    if (block) {
      throw new ForbiddenException({
        code: 'USER_BLOCKED',
        message: 'You cannot start a conversation with this user',
      });
    }

    // Check if conversation already exists
    const existing = await this.prisma.conversation.findFirst({
      where: {
        AND: [
          { participants: { some: { userId } } },
          { participants: { some: { userId: targetUserId } } },
        ],
      },
    });

    if (existing) {
      return { data: { id: existing.id } };
    }

    // Create new conversation in transaction
    const newConv = await this.prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.create({
        data: {},
      });

      await tx.conversationParticipant.createMany({
        data: [
          { conversationId: conv.id, userId },
          { conversationId: conv.id, userId: targetUserId },
        ],
      });

      return conv;
    });

    return { data: { id: newConv.id } };
  }

  /**
   * Get all messages in a conversation. Protects against IDOR.
   */
  async getMessages(userId: number, conversationId: number, limit = 50, offset = 0) {
    // 1. Verify user is a participant of the conversation
    const isParticipant = await this.prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId },
      },
    });

    if (!isParticipant) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant of this conversation',
      });
    }

    // 2. Fetch messages
    const messages = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' }, // Ascending for standard chat stream layout
      take: limit,
      skip: offset,
    });

    return {
      data: messages.map((m) => ({
        id: m.id,
        senderId: m.senderId,
        text: m.text,
        createdAt: m.createdAt,
        readAt: m.readAt,
      })),
      meta: {
        limit,
        offset,
      },
    };
  }

  /**
   * Send a message to a conversation.
   */
  async sendMessage(userId: number, conversationId: number, text: string) {
    // 1. Verify user is participant
    const isParticipant = await this.prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId },
      },
      include: {
        conversation: {
          include: {
            participants: true,
          },
        },
      },
    });

    if (!isParticipant) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant of this conversation',
      });
    }

    // 2. Check blocks
    const otherPart = isParticipant.conversation.participants.find((p) => p.userId !== userId);
    if (otherPart) {
      const block = await this.prisma.block.findFirst({
        where: {
          OR: [
            { userId, blockedUserId: otherPart.userId },
            { userId: otherPart.userId, blockedUserId: userId },
          ],
        },
      });

      if (block) {
        throw new ForbiddenException({
          code: 'USER_BLOCKED',
          message: 'You cannot send messages to this user',
        });
      }
    }

    // 3. Write message and update conversation updatedAt
    const message = await this.prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          conversationId,
          senderId: userId,
          text,
        },
      });

      await tx.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });

      return msg;
    });

    return {
      data: {
        id: message.id,
        senderId: message.senderId,
        text: message.text,
        createdAt: message.createdAt,
      },
    };
  }
}

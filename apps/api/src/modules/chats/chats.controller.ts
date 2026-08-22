import { Controller, Get, Post, Body, Param, Query, ParseIntPipe, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { ChatsService } from './chats.service.js';
import { CreateConversationDto } from './dto/create-conversation.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ChatsController {
  constructor(private readonly chatsService: ChatsService) {}

  @Get()
  async getConversations(@GetUser('id') userId: number) {
    return this.chatsService.getConversations(userId);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async createConversation(
    @GetUser('id') userId: number,
    @Body() dto: CreateConversationDto,
  ) {
    return this.chatsService.createConversation(userId, dto.targetUserId);
  }

  @Get(':id/messages')
  async getMessages(
    @GetUser('id') userId: number,
    @Param('id', ParseIntPipe) conversationId: number,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    const lim = limit ? parseInt(limit.toString(), 10) : 50;
    const off = offset ? parseInt(offset.toString(), 10) : 0;
    return this.chatsService.getMessages(userId, conversationId, lim, off);
  }

  @Post(':id/messages')
  async sendMessage(
    @GetUser('id') userId: number,
    @Param('id', ParseIntPipe) conversationId: number,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatsService.sendMessage(userId, conversationId, dto.text);
  }
}

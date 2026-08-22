import { Controller, Get, Post, Delete, Body, Param, ParseIntPipe, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { SocialService } from './social.service.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';

@Controller('social')
@UseGuards(JwtAuthGuard)
export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  @Get('favorites')
  async getFavorites(@GetUser('id') userId: number) {
    return this.socialService.getFavorites(userId);
  }

  @Post('favorites/:userId')
  @HttpCode(HttpStatus.OK)
  async toggleFavorite(
    @GetUser('id') userId: number,
    @Param('userId', ParseIntPipe) targetUserId: number,
  ) {
    return this.socialService.toggleFavorite(userId, targetUserId);
  }

  @Post('blocks/:userId')
  @HttpCode(HttpStatus.OK)
  async blockUser(
    @GetUser('id') userId: number,
    @Param('userId', ParseIntPipe) blockedUserId: number,
  ) {
    return this.socialService.blockUser(userId, blockedUserId);
  }

  @Delete('blocks/:userId')
  @HttpCode(HttpStatus.OK)
  async unblockUser(
    @GetUser('id') userId: number,
    @Param('userId', ParseIntPipe) blockedUserId: number,
  ) {
    return this.socialService.unblockUser(userId, blockedUserId);
  }

  @Post('reports')
  async createReport(
    @GetUser('id') reporterId: number,
    @Body() dto: CreateReportDto,
  ) {
    return this.socialService.createReport(reporterId, dto);
  }
}

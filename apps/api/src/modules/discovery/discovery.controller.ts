import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DiscoveryService } from './discovery.service.js';
import { ViewportQueryDto } from './dto/viewport-query.dto.js';
import { NearbyQueryDto } from './dto/nearby-query.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';

@Controller('discovery')
@UseGuards(JwtAuthGuard)
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get('users')
  async getUsersInViewport(
    @GetUser('id') currentUserId: number,
    @Query() query: ViewportQueryDto,
  ) {
    return this.discoveryService.findUsersInViewport(currentUserId, query);
  }

  @Get('nearby')
  async getNearbyUsers(
    @GetUser('id') currentUserId: number,
    @Query() query: NearbyQueryDto,
  ) {
    return this.discoveryService.findNearbyUsers(currentUserId, query);
  }
}

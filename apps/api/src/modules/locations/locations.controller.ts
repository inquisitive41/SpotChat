import { Controller, Post, Patch, Delete, Body, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { LocationsService } from './locations.service.js';
import { UpdateLocationDto } from './dto/update-location.dto.js';
import { UpdateLocationSettingsDto } from './dto/update-location-settings.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';

@Controller()
@UseGuards(JwtAuthGuard)
export class LocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Post('me/location')
  @HttpCode(HttpStatus.OK)
  async updateLocation(
    @GetUser('id') userId: number,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.locationsService.updateLocation(userId, dto);
  }

  @Patch('me/location-settings')
  async updateSettings(
    @GetUser('id') userId: number,
    @Body() dto: UpdateLocationSettingsDto,
  ) {
    return this.locationsService.updateSettings(userId, dto);
  }

  @Delete('me/location/history')
  async deleteLocationHistory(@GetUser('id') userId: number) {
    return this.locationsService.deleteLocationHistory(userId);
  }
}

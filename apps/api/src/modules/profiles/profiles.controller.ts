import { Controller, Get, Patch, Body, UseGuards } from '@nestjs/common';
import { ProfilesService } from './profiles.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GetUser } from '../../common/decorators/get-user.decorator.js';

@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profilesService: ProfilesService) {}

  @Get('languages')
  async getLanguages() {
    return this.profilesService.getLanguages();
  }

  @Get('goals')
  async getGoals() {
    return this.profilesService.getGoals();
  }

  @Get('interests')
  async getInterests() {
    return this.profilesService.getInterests();
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  async updateMyProfile(
    @GetUser('id') userId: number,
    @Body() updateDto: UpdateProfileDto,
  ) {
    return this.profilesService.updateProfile(userId, updateDto);
  }
}

import { IsOptional, IsEnum, IsBoolean, IsInt, Min, Max } from 'class-validator';
import { LocationVisibility } from '@prisma/client';

export class UpdateLocationSettingsDto {
  @IsOptional()
  @IsEnum(LocationVisibility)
  locationVisibility?: LocationVisibility;

  @IsOptional()
  @IsBoolean()
  trackingEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(60) // minimum interval 1 minute
  @Max(86400) // maximum interval 24 hours
  trackingInterval?: number;
}

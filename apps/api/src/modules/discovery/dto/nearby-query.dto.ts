import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsInt, Min, Max, IsBoolean } from 'class-validator';

export class NearbyQueryDto {
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000) // Max radius 1000 km
  radius?: number = 10; // Default 10 km

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  languageId?: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  goalId?: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  interestId?: number;

  @Type(() => Boolean)
  @IsOptional()
  @IsBoolean()
  onlineOnly?: boolean = false;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

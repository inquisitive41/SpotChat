import { IsString, IsOptional, IsNotEmpty, IsDateString, IsEnum, IsArray, IsInt } from 'class-validator';
import { LocationVisibility } from '@prisma/client';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  displayName?: string;

  @IsOptional()
  @IsString()
  bio?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsEnum(LocationVisibility)
  locationVisibility?: LocationVisibility;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  languageIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  interestIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  goalIds?: number[];
}

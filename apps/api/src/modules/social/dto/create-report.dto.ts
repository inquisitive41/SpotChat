import { IsInt, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { ReportReason } from '@prisma/client';

export class CreateReportDto {
  @IsInt()
  targetUserId!: number;

  @IsEnum(ReportReason)
  reason!: ReportReason;

  @IsOptional()
  @IsString()
  @MinLength(3)
  comment?: string;
}

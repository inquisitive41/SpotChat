import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsInt } from 'class-validator';

export class ViewportQueryDto {
  @Type(() => Number)
  @IsNumber()
  north!: number;

  @Type(() => Number)
  @IsNumber()
  south!: number;

  @Type(() => Number)
  @IsNumber()
  east!: number;

  @Type(() => Number)
  @IsNumber()
  west!: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  zoom?: number;
}

// apps/api/src/analysis-categories/dto/analysis-category.dto.ts
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class AnalysisCategoryRuleDto {
  @IsString()
  @Length(1, 120)
  familyCode!: string;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  minYear?: number | null;
}

export class CreateAnalysisCategoryDto {
  @IsString()
  @Length(2, 80)
  name!: string;

  @IsBoolean()
  includeAllFamilies!: boolean;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  allFamiliesMinYear?: number | null;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AnalysisCategoryRuleDto)
  rules!: AnalysisCategoryRuleDto[];
}

export class UpdateAnalysisCategoryDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  includeAllFamilies?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  allFamiliesMinYear?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AnalysisCategoryRuleDto)
  rules?: AnalysisCategoryRuleDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

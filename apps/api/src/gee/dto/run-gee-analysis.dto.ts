import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator';

export class RunGeeAnalysisDto {
  @IsIn(['image', 'landsat', 'deforestation'])
  operation!: 'image' | 'landsat' | 'deforestation';

  @IsOptional()
  @IsUUID()
  farmId?: string;
  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;
}

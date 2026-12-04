import { Module } from '@nestjs/common';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

@Module({
  providers: [AnalysisCategoryResolver],
  exports: [AnalysisCategoryResolver],
})
export class AnalysisCategoriesModule {}

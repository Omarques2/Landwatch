// apps/api/src/analysis-categories/analysis-categories.module.ts
import { Module } from '@nestjs/common';
import { AdminAnalysisCategoriesController } from './admin-analysis-categories.controller';
import { AnalysisCategoriesController } from './analysis-categories.controller';
import { AnalysisCategoriesService } from './analysis-categories.service';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

@Module({
  controllers: [
    AnalysisCategoriesController,
    AdminAnalysisCategoriesController,
  ],
  providers: [AnalysisCategoryResolver, AnalysisCategoriesService],
  exports: [AnalysisCategoryResolver],
})
export class AnalysisCategoriesModule {}

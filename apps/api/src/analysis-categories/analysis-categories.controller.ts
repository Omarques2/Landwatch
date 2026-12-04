// apps/api/src/analysis-categories/analysis-categories.controller.ts
import { Controller, Get } from '@nestjs/common';
import { AnalysisCategoriesService } from './analysis-categories.service';

@Controller('v1/analysis-categories')
export class AnalysisCategoriesController {
  constructor(private readonly categories: AnalysisCategoriesService) {}

  @Get()
  list() {
    return this.categories.listActive();
  }
}

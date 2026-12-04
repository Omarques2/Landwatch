// apps/api/src/analysis-categories/admin-analysis-categories.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PlatformAdminGuard } from '../auth/platform-admin.guard';
import { AnalysisCategoriesService } from './analysis-categories.service';
import {
  CreateAnalysisCategoryDto,
  UpdateAnalysisCategoryDto,
} from './dto/analysis-category.dto';

@Controller('v1/admin/analysis-categories')
@UseGuards(PlatformAdminGuard)
export class AdminAnalysisCategoriesController {
  constructor(private readonly categories: AnalysisCategoriesService) {}

  @Get()
  list() {
    return this.categories.listAll();
  }

  @Get('families')
  families() {
    return this.categories.listFamilies();
  }

  @Post()
  create(@Body() dto: CreateAnalysisCategoryDto) {
    return this.categories.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAnalysisCategoryDto,
  ) {
    return this.categories.update(id, dto);
  }
}

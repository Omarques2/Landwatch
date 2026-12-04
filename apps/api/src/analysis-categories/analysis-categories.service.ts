// apps/api/src/analysis-categories/analysis-categories.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AnalysisCategoryResolver } from './analysis-category-resolver';
import {
  buildFamilyCatalog,
  type CategoryRule,
  type DatasetFamily,
} from './analysis-category-rules';

type CategoryInput = {
  name?: string;
  includeAllFamilies?: boolean;
  allFamiliesMinYear?: number | null;
  rules?: Array<{ familyCode: string; minYear?: number | null }>;
  isActive?: boolean;
};

type ProfileWithRules = Prisma.AnalysisProfileGetPayload<{
  include: { rules: true };
}>;

function categoryCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function shape(profile: ProfileWithRules) {
  return {
    id: profile.id,
    code: profile.code,
    name: profile.name,
    isDefault: profile.isDefault,
    isSystem: profile.isSystem,
    isActive: profile.isActive,
    includeAllFamilies: profile.includeAllFamilies,
    allFamiliesMinYear: profile.allFamiliesMinYear,
    rules: profile.rules
      .map((rule) => ({ familyCode: rule.familyCode, minYear: rule.minYear }))
      .sort((a, b) => a.familyCode.localeCompare(b.familyCode)),
  };
}

@Injectable()
export class AnalysisCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: AnalysisCategoryResolver,
  ) {}

  async listActive() {
    const rows = await this.prisma.analysisProfile.findMany({
      where: { isActive: true },
      include: { rules: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return rows.map(shape);
  }

  async listAll() {
    const rows = await this.prisma.analysisProfile.findMany({
      include: { rules: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return rows.map(shape);
  }

  async listFamilies(): Promise<DatasetFamily[]> {
    return buildFamilyCatalog(await this.resolver.fetchCatalog(this.prisma));
  }

  async create(
    input: Required<
      Pick<CategoryInput, 'name' | 'includeAllFamilies' | 'rules'>
    > &
      CategoryInput,
  ) {
    const name = input.name.trim();
    const rules = await this.validateRules(input.rules);
    this.assertNotEmpty(input.includeAllFamilies, rules);
    try {
      const created = await this.prisma.analysisProfile.create({
        data: {
          code: categoryCode(name),
          name,
          includeAllFamilies: input.includeAllFamilies,
          allFamiliesMinYear: input.allFamiliesMinYear ?? null,
          rules: { create: rules },
        },
        include: { rules: true },
      });
      return shape(created);
    } catch (error) {
      throw this.mapUniqueError(error);
    }
  }

  async update(id: string, input: CategoryInput) {
    const current = await this.prisma.analysisProfile.findUnique({
      where: { id },
      include: { rules: true },
    });
    if (!current) {
      throw new NotFoundException({
        code: 'ANALYSIS_CATEGORY_NOT_FOUND',
        message: 'Categoria de análise não encontrada.',
      });
    }
    const name = input.name?.trim();
    if (
      current.isSystem &&
      ((name !== undefined && name !== current.name) ||
        input.isActive === false)
    ) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED',
        message:
          'Categorias do sistema não podem ser renomeadas nem desativadas.',
      });
    }
    if (input.isActive === false && current.isActive) {
      const schedules = await this.prisma.analysisSchedule.count({
        where: { profileId: id, isActive: true },
      });
      if (schedules > 0) {
        throw new ConflictException({
          code: 'ANALYSIS_CATEGORY_IN_USE',
          message: `Categoria usada por ${schedules} agendamento(s) ativo(s).`,
        });
      }
    }
    const rules = input.rules ? await this.validateRules(input.rules) : null;
    this.assertNotEmpty(
      input.includeAllFamilies ?? current.includeAllFamilies,
      rules ?? current.rules,
    );
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        if (rules) {
          await tx.analysisProfileRule.deleteMany({ where: { profileId: id } });
        }
        return tx.analysisProfile.update({
          where: { id },
          data: {
            ...(name !== undefined
              ? {
                  name,
                  code: current.isSystem ? current.code : categoryCode(name),
                }
              : {}),
            ...(input.includeAllFamilies !== undefined
              ? { includeAllFamilies: input.includeAllFamilies }
              : {}),
            ...(input.allFamiliesMinYear !== undefined
              ? { allFamiliesMinYear: input.allFamiliesMinYear }
              : {}),
            ...(input.isActive !== undefined
              ? { isActive: input.isActive }
              : {}),
            ...(rules ? { rules: { create: rules } } : {}),
          },
          include: { rules: true },
        });
      });
      return shape(updated);
    } catch (error) {
      throw this.mapUniqueError(error);
    }
  }

  private async validateRules(
    rules: Array<{ familyCode: string; minYear?: number | null }>,
  ): Promise<CategoryRule[]> {
    const families = new Map(
      (await this.listFamilies()).map((family) => [family.familyCode, family]),
    );
    const seen = new Set<string>();
    return rules.map((rule) => {
      const family = families.get(rule.familyCode);
      const minYear = rule.minYear ?? null;
      const invalid =
        !family ||
        seen.has(rule.familyCode) ||
        (minYear !== null && family.years.length === 0);
      if (invalid) {
        throw new BadRequestException({
          code: 'ANALYSIS_CATEGORY_FAMILY_INVALID',
          message: `Família de dataset inválida: ${rule.familyCode}`,
        });
      }
      seen.add(rule.familyCode);
      return { familyCode: rule.familyCode, minYear };
    });
  }

  private assertNotEmpty(includeAllFamilies: boolean, rules: unknown[]) {
    if (!includeAllFamilies && rules.length === 0) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_EMPTY',
        message: 'Selecione ao menos uma família de dataset.',
      });
    }
  }

  private mapUniqueError(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException({
        code: 'ANALYSIS_CATEGORY_NAME_TAKEN',
        message: 'Já existe uma categoria com esse nome.',
      });
    }
    return error;
  }
}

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
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function assertValidName(name: string) {
  if (name.length < 2 || !categoryCode(name)) {
    throw new BadRequestException({
      code: 'ANALYSIS_CATEGORY_NAME_INVALID',
      message:
        'Informe um nome com ao menos 2 caracteres e uma letra ou número.',
    });
  }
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
    assertValidName(name);
    const rules = await this.validateRules(input.rules);
    this.assertNotEmpty(input.includeAllFamilies, rules);
    try {
      const created = await this.prisma.analysisProfile.create({
        data: {
          code: categoryCode(name),
          name,
          includeAllFamilies: input.includeAllFamilies,
          allFamiliesMinYear: input.includeAllFamilies
            ? (input.allFamiliesMinYear ?? null)
            : null,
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
    if (name !== undefined) assertValidName(name);
    const nextIncludeAll =
      typeof input.includeAllFamilies === 'boolean'
        ? input.includeAllFamilies
        : current.includeAllFamilies;
    const nextIsActive =
      typeof input.isActive === 'boolean' ? input.isActive : undefined;
    if (
      current.isSystem &&
      ((name !== undefined && name !== current.name) || nextIsActive === false)
    ) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED',
        message:
          'Categorias do sistema não podem ser renomeadas nem desativadas.',
      });
    }
    if (nextIsActive === false && current.isActive) {
      const schedules = await this.prisma.analysisSchedule.count({
        where: { profileId: id },
      });
      if (schedules > 0) {
        throw new ConflictException({
          code: 'ANALYSIS_CATEGORY_IN_USE',
          message: `Categoria usada por ${schedules} agendamento(s).`,
        });
      }
    }
    const rules = input.rules ? await this.validateRules(input.rules) : null;
    this.assertNotEmpty(nextIncludeAll, rules ?? current.rules);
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
            ...(typeof input.includeAllFamilies === 'boolean'
              ? { includeAllFamilies: input.includeAllFamilies }
              : {}),
            ...(!nextIncludeAll
              ? { allFamiliesMinYear: null }
              : input.allFamiliesMinYear !== undefined
                ? { allFamiliesMinYear: input.allFamiliesMinYear }
                : {}),
            ...(nextIsActive !== undefined ? { isActive: nextIsActive } : {}),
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

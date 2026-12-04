import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Inject } from '@nestjs/common';
import {
  AnalysisKind,
  AnalysisStatus,
  ScheduleFrequency,
} from '@prisma/client';
import type { Claims } from '../auth/claims.type';
import type { ActorContext } from '../auth/actor-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { AnalysesService } from '../analyses/analyses.service';
import { NOW_PROVIDER } from '../analyses/analysis-runner.service';

@Injectable()
export class SchedulesService {
  private readonly logger = new Logger(SchedulesService.name);
  private readonly nowProvider: () => Date;

  constructor(
    private readonly prisma: PrismaService,
    private readonly analyses: AnalysesService,
    @Optional() @Inject(NOW_PROVIDER) nowProvider?: () => Date,
  ) {
    this.nowProvider = nowProvider ?? (() => new Date());
  }

  async create(
    claims: Claims,
    input: {
      farmId: string;
      analysisKind: AnalysisKind;
      frequency: ScheduleFrequency;
      timezone?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    const userId = await this.resolveUserId(claims);
    await this.ensureFarm(input.farmId);
    return this.createForUser(userId, null, input);
  }

  async createForActor(
    actor: ActorContext,
    input: {
      farmId: string;
      analysisKind: AnalysisKind;
      frequency: ScheduleFrequency;
      timezone?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    const farm = await this.ensureFarmForActor(actor, input.farmId);
    return this.createForUser(actor.userId, farm.orgId, input);
  }

  private async createForUser(
    userId: string,
    orgId: string | null,
    input: {
      farmId: string;
      analysisKind: AnalysisKind;
      frequency: ScheduleFrequency;
      timezone?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    const profileId =
      input.analysisKind === AnalysisKind.STANDARD && input.analysisCategoryId
        ? await this.analyses.assertCategoryUsable(input.analysisCategoryId)
        : null;
    const now = this.nowProvider();
    const schedule = await this.prisma.analysisSchedule.create({
      data: {
        farmId: input.farmId,
        orgId: orgId ?? undefined,
        analysisKind: input.analysisKind,
        frequency: input.frequency,
        timezone: input.timezone?.trim() || 'UTC',
        isActive: input.isActive ?? true,
        nextRunAt: this.calculateInitialNextRunAt(now, input.frequency),
        createdByUserId: userId,
        profileId,
      },
      include: { farm: { select: { name: true } } },
    });

    return {
      ...this.shapeSchedule(schedule),
      farmName: schedule.farm?.name ?? null,
    };
  }

  async list(params: {
    page: number;
    pageSize: number;
    farmId?: string;
    isActive?: boolean;
  }) {
    return this.listForActor(null, params);
  }

  async listForActor(
    actor: ActorContext | null,
    params: {
      page: number;
      pageSize: number;
      farmId?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    const where = {
      // Global operators (platform admin/user) list schedules of all orgs;
      // tenants are restricted to their org.
      ...(actor && !(actor.isPlatformAdmin || actor.isPlatformUser)
        ? { orgId: actor.orgId }
        : {}),
      ...(params.farmId ? { farmId: params.farmId } : {}),
      ...(typeof params.isActive === 'boolean'
        ? { isActive: params.isActive }
        : {}),
    };
    const skip = (params.page - 1) * params.pageSize;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.analysisSchedule.count({ where }),
      this.prisma.analysisSchedule.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
        include: { farm: { select: { name: true } } },
      }),
    ]);
    const scheduleIds = rows.map((row) => row.id);
    const inFlightRows = scheduleIds.length
      ? await this.prisma.analysis.findMany({
          where: {
            scheduleId: { in: scheduleIds },
            status: {
              in: [AnalysisStatus.pending, AnalysisStatus.running],
            },
          },
          select: { scheduleId: true },
        })
      : [];
    const inFlightBySchedule = new Set(
      inFlightRows
        .map((row) => row.scheduleId)
        .filter((value): value is string => typeof value === 'string'),
    );

    return {
      page: params.page,
      pageSize: params.pageSize,
      total,
      rows: rows.map((row) => ({
        ...this.shapeSchedule(row),
        farmName: row.farm?.name ?? null,
        hasInFlightAnalysis: inFlightBySchedule.has(row.id),
      })),
    };
  }

  async update(
    id: string,
    input: {
      analysisKind?: AnalysisKind;
      frequency?: ScheduleFrequency;
      timezone?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    return this.updateForActor(null, id, input);
  }

  async updateForActor(
    actor: ActorContext | null,
    id: string,
    input: {
      analysisKind?: AnalysisKind;
      frequency?: ScheduleFrequency;
      timezone?: string;
      isActive?: boolean;
      analysisCategoryId?: string;
    },
  ) {
    const current = await this.prisma.analysisSchedule.findUnique({
      where: { id },
      include: { farm: { select: { name: true } } },
    });
    if (!current) {
      throw new NotFoundException({
        code: 'SCHEDULE_NOT_FOUND',
        message: 'Schedule not found',
      });
    }
    this.assertCanUseSchedule(actor, current.orgId ?? null);

    const now = this.nowProvider();
    const nextRunAt =
      input.frequency !== undefined
        ? this.calculateInitialNextRunAt(now, input.frequency)
        : current.nextRunAt;

    const updated = await this.prisma.analysisSchedule.update({
      where: { id },
      data: {
        analysisKind: input.analysisKind,
        frequency: input.frequency,
        timezone: input.timezone?.trim(),
        isActive: input.isActive,
        nextRunAt,
      },
      include: { farm: { select: { name: true } } },
    });

    return {
      ...this.shapeSchedule(updated),
      farmName: updated.farm?.name ?? null,
    };
  }

  async pause(id: string) {
    return this.pauseForActor(null, id);
  }

  async pauseForActor(actor: ActorContext | null, id: string) {
    await this.ensureScheduleForActor(actor, id);
    return this.prisma.analysisSchedule.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async resume(id: string) {
    return this.resumeForActor(null, id);
  }

  async resumeForActor(actor: ActorContext | null, id: string) {
    const schedule = await this.prisma.analysisSchedule.findUnique({
      where: { id },
    });
    if (!schedule) {
      throw new NotFoundException({
        code: 'SCHEDULE_NOT_FOUND',
        message: 'Schedule not found',
      });
    }
    this.assertCanUseSchedule(actor, schedule.orgId ?? null);
    const now = this.nowProvider();
    const nextRunAt =
      schedule.nextRunAt <= now
        ? this.calculateNextRunAt(now, schedule.frequency)
        : schedule.nextRunAt;

    return this.prisma.analysisSchedule.update({
      where: { id },
      data: {
        isActive: true,
        nextRunAt,
      },
    });
  }

  async runDue() {
    const now = this.nowProvider();
    const due = await this.prisma.analysisSchedule.findMany({
      where: {
        isActive: true,
        nextRunAt: { lte: now },
      },
      orderBy: { nextRunAt: 'asc' },
      take: 200,
    });

    let processed = 0;
    let created = 0;
    let failed = 0;

    for (const schedule of due) {
      const nextRunAt = this.calculateNextRunAt(now, schedule.frequency);
      const claimed = await this.prisma.analysisSchedule.updateMany({
        where: {
          id: schedule.id,
          isActive: true,
          nextRunAt: { lte: now },
        },
        data: {
          lastRunAt: now,
          nextRunAt,
        },
      });
      if (!claimed.count) continue;

      processed += 1;
      try {
        await this.analyses.createScheduled({
          farmId: schedule.farmId,
          createdByUserId: schedule.createdByUserId,
          analysisKind: schedule.analysisKind,
          scheduleId: schedule.id,
          profileId: schedule.profileId,
        });
        created += 1;
      } catch (error) {
        this.logger.warn(
          JSON.stringify({
            event: 'schedule.run.failed',
            scheduleId: schedule.id,
            code:
              (error as { response?: { code?: string } })?.response?.code ??
              null,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        failed += 1;
      }
    }

    return { processed, created, failed };
  }

  async runNow(id: string) {
    return this.runNowForActor(null, id);
  }

  async runNowForActor(actor: ActorContext | null, id: string) {
    const schedule = await this.prisma.analysisSchedule.findUnique({
      where: { id },
    });
    if (!schedule) {
      throw new NotFoundException({
        code: 'SCHEDULE_NOT_FOUND',
        message: 'Schedule not found',
      });
    }
    this.assertCanUseSchedule(actor, schedule.orgId ?? null);
    const inFlight = await this.prisma.analysis.findFirst({
      where: {
        scheduleId: id,
        status: {
          in: [AnalysisStatus.pending, AnalysisStatus.running],
        },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (inFlight) {
      throw new ConflictException({
        code: 'SCHEDULE_ALREADY_RUNNING',
        message: 'Schedule already has a processing analysis',
        analysisId: inFlight.id,
      });
    }

    const now = this.nowProvider();
    const nextRunAt = this.calculateNextRunAt(now, schedule.frequency);
    const updated = await this.prisma.analysisSchedule.updateMany({
      where: {
        id,
        updatedAt: schedule.updatedAt,
      },
      data: {
        lastRunAt: now,
        nextRunAt,
      },
    });
    if (!updated.count) {
      throw new ConflictException({
        code: 'SCHEDULE_CONCURRENT_UPDATE',
        message: 'Schedule was updated by another request',
      });
    }

    const analysis = await this.analyses.createScheduled({
      farmId: schedule.farmId,
      createdByUserId: schedule.createdByUserId,
      analysisKind: schedule.analysisKind,
      scheduleId: schedule.id,
      profileId: schedule.profileId,
    });

    return {
      scheduleId: schedule.id,
      created: 1,
      analysisId: analysis.id,
      nextRunAt,
    };
  }

  private calculateNextRunAt(from: Date, frequency: ScheduleFrequency) {
    const next = new Date(from);
    if (frequency === ScheduleFrequency.DAILY) {
      next.setUTCDate(next.getUTCDate() + 1);
      return next;
    }
    if (frequency === ScheduleFrequency.WEEKLY) {
      next.setUTCDate(next.getUTCDate() + 7);
      return next;
    }
    if (frequency === ScheduleFrequency.BIWEEKLY) {
      next.setUTCDate(next.getUTCDate() + 14);
      return next;
    }
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next;
  }

  private calculateInitialNextRunAt(from: Date, frequency: ScheduleFrequency) {
    if (frequency === ScheduleFrequency.DAILY) return from;
    return this.calculateNextRunAt(from, frequency);
  }

  private async ensureFarm(farmId: string) {
    const farm = await this.prisma.farm.findUnique({
      where: { id: farmId },
      select: { id: true },
    });
    if (!farm) {
      throw new NotFoundException({
        code: 'FARM_NOT_FOUND',
        message: 'Farm not found',
      });
    }
  }

  private async ensureFarmForActor(actor: ActorContext, farmId: string) {
    const farm = await this.prisma.farm.findUnique({
      where: { id: farmId },
      select: { id: true, orgId: true },
    });
    if (!farm) {
      throw new NotFoundException({
        code: 'FARM_NOT_FOUND',
        message: 'Farm not found',
      });
    }
    if (!actor.isPlatformAdmin && farm.orgId !== actor.orgId) {
      throw new NotFoundException({
        code: 'FARM_NOT_FOUND',
        message: 'Farm not found',
      });
    }
    // A schedule must belong to an organization. Block org-less farms for
    // EVERYONE (including platform admin) so a scheduled run can never produce
    // an analysis with orgId = null.
    if (farm.orgId === null) {
      throw new BadRequestException({
        code: 'FARM_ORG_REQUIRED',
        message: 'Cannot schedule analyses for a farm without an organization.',
      });
    }
    return farm;
  }

  private async ensureScheduleForActor(actor: ActorContext | null, id: string) {
    const schedule = await this.prisma.analysisSchedule.findUnique({
      where: { id },
      select: { id: true, orgId: true },
    });
    if (!schedule) {
      throw new NotFoundException({
        code: 'SCHEDULE_NOT_FOUND',
        message: 'Schedule not found',
      });
    }
    this.assertCanUseSchedule(actor, schedule.orgId ?? null);
    return schedule;
  }

  private assertCanUseSchedule(
    actor: ActorContext | null,
    orgId: string | null,
  ) {
    if (!actor || actor.isPlatformAdmin) return;
    if (!actor.orgId || orgId !== actor.orgId) {
      throw new NotFoundException({
        code: 'SCHEDULE_NOT_FOUND',
        message: 'Schedule not found',
      });
    }
  }

  private async resolveUserId(claims: Claims) {
    const user = await this.prisma.user.findUnique({
      where: { identityUserId: String(claims.sub) },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found',
      });
    }
    return user.id;
  }

  private shapeSchedule(row: {
    farm?: { name: string } | null;
    [key: string]: unknown;
  }) {
    const value = { ...row };
    delete value.farm;
    return value;
  }
}

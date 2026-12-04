import { AnalysisKind, ScheduleFrequency } from '@prisma/client';
import { SchedulesService } from './schedules.service';

describe('SchedulesService', () => {
  const now = new Date('2026-02-12T10:00:00.000Z');

  function makePrismaMock() {
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'user-1' }),
      },
      farm: {
        findUnique: jest.fn().mockResolvedValue({ id: 'farm-1' }),
      },
      analysis: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      analysisSchedule: {
        create: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    prisma.$transaction = jest.fn(async (ops: any[]) => Promise.all(ops));
    return prisma;
  }

  it('stores the validated category on STANDARD schedules', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.create.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
      isActive: true,
      nextRunAt: new Date('2026-02-19T10:00:00.000Z'),
      farm: { name: 'Farm 1' },
    });
    const analyses = {
      createScheduled: jest.fn(),
      assertCategoryUsable: jest.fn().mockResolvedValue('cat-2'),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.create({ sub: 'entra-sub' } as any, {
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
      analysisCategoryId: 'cat-2',
    });

    expect(analyses.assertCategoryUsable).toHaveBeenCalledWith('cat-2');
    expect(prisma.analysisSchedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ profileId: 'cat-2' }),
      }),
    );
  });

  it('runs due schedules with their category', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findMany.mockResolvedValue([
      {
        id: 'schedule-1',
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.STANDARD,
        frequency: ScheduleFrequency.WEEKLY,
        profileId: 'cat-2',
      },
    ]);
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });
    const analyses = {
      createScheduled: jest.fn().mockResolvedValue({ id: 'analysis-1' }),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.runDue();

    expect(analyses.createScheduled).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: 'schedule-1', profileId: 'cat-2' }),
    );
  });

  it('creates weekly schedule for STANDARD analysis', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.create.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
      isActive: true,
      nextRunAt: new Date('2026-02-19T10:00:00.000Z'),
      farm: { name: 'Farm 1' },
    });
    const analyses = { createScheduled: jest.fn() };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    const result = await service.create({ sub: 'entra-sub' } as any, {
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
    });

    expect(prisma.analysisSchedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          farmId: 'farm-1',
          analysisKind: AnalysisKind.STANDARD,
          frequency: ScheduleFrequency.WEEKLY,
          nextRunAt: new Date('2026-02-19T10:00:00.000Z'),
        }),
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({
        id: 'schedule-1',
        farmName: 'Farm 1',
      }),
    );
  });

  it('does not allow tenant schedule creation for a public (null-org) farm', async () => {
    const prisma = makePrismaMock();
    prisma.farm.findUnique.mockResolvedValue({
      id: 'farm-public',
      orgId: null,
    });
    const analyses = { createScheduled: jest.fn() };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    const tenantActor = {
      userId: 'user-1',
      subject: 'entra-sub',
      orgId: 'org-1',
      orgRole: 'member',
      isPlatformAdmin: false,
      isPlatformOrgAdmin: false,
      source: 'user',
    } as any;

    await expect(
      service.createForActor(tenantActor, {
        farmId: 'farm-public',
        analysisKind: AnalysisKind.STANDARD,
        frequency: ScheduleFrequency.WEEKLY,
      }),
    ).rejects.toMatchObject({ response: { code: 'FARM_NOT_FOUND' } });
    expect(prisma.analysisSchedule.create).not.toHaveBeenCalled();
  });

  it('blocks platform admin from scheduling a null-org farm', async () => {
    const prisma = makePrismaMock();
    prisma.farm.findUnique.mockResolvedValue({
      id: 'farm-public',
      orgId: null,
    });
    const analyses = { createScheduled: jest.fn() };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    const adminActor = {
      userId: 'admin-1',
      subject: 'entra-admin',
      orgId: null,
      orgRole: null,
      isPlatformAdmin: true,
      isPlatformOrgAdmin: true,
      source: 'user',
    } as any;

    await expect(
      service.createForActor(adminActor, {
        farmId: 'farm-public',
        analysisKind: AnalysisKind.STANDARD,
        frequency: ScheduleFrequency.WEEKLY,
      }),
    ).rejects.toMatchObject({ response: { code: 'FARM_ORG_REQUIRED' } });
    expect(prisma.analysisSchedule.create).not.toHaveBeenCalled();
  });

  it('lists schedules of all orgs for a platform operator (no org filter)', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.count.mockResolvedValue(0);
    prisma.analysisSchedule.findMany.mockResolvedValue([]);
    const service = new SchedulesService(
      prisma,
      { createScheduled: jest.fn() } as any,
      () => now,
    );

    await service.listForActor(
      {
        userId: 'op',
        subject: 's',
        orgId: 'org-platform',
        orgRole: 'member',
        isPlatformAdmin: false,
        isPlatformUser: true,
        isPlatformOrgAdmin: false,
        source: 'user',
      } as any,
      { page: 1, pageSize: 20 },
    );

    expect(prisma.analysisSchedule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('runs due schedules and creates analyses', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findMany.mockResolvedValue([
      {
        id: 'schedule-1',
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.DETER,
        frequency: ScheduleFrequency.BIWEEKLY,
      },
    ]);
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });

    const analyses = {
      createScheduled: jest.fn().mockResolvedValue({ id: 'analysis-1' }),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    const result = await service.runDue();

    expect(analyses.createScheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.DETER,
        scheduleId: 'schedule-1',
      }),
    );
    expect(result).toEqual({ processed: 1, created: 1, failed: 0 });
  });

  it('creates daily schedule due immediately for first run', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.create.mockResolvedValue({
      id: 'schedule-daily',
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.DAILY,
      isActive: true,
      nextRunAt: now,
      farm: { name: 'Farm 1' },
    });
    const analyses = { createScheduled: jest.fn() };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.create({ sub: 'entra-sub' } as any, {
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.DAILY,
    });

    expect(prisma.analysisSchedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          frequency: ScheduleFrequency.DAILY,
          nextRunAt: now,
        }),
      }),
    );
  });

  it('runs one schedule immediately via runNow', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findUnique.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      createdByUserId: 'user-1',
      analysisKind: AnalysisKind.DETER,
      frequency: ScheduleFrequency.DAILY,
      updatedAt: new Date('2026-02-12T09:59:00.000Z'),
    });
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });
    const analyses = {
      createScheduled: jest.fn().mockResolvedValue({ id: 'analysis-1' }),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    const result = await service.runNow('schedule-1');

    expect(prisma.analysisSchedule.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'schedule-1' }),
        data: expect.objectContaining({
          lastRunAt: now,
          nextRunAt: new Date('2026-02-13T10:00:00.000Z'),
        }),
      }),
    );
    expect(analyses.createScheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        scheduleId: 'schedule-1',
        analysisKind: AnalysisKind.DETER,
      }),
    );
    expect(result).toEqual({
      scheduleId: 'schedule-1',
      created: 1,
      analysisId: 'analysis-1',
      nextRunAt: new Date('2026-02-13T10:00:00.000Z'),
    });
  });

  it('passes the schedule category on runNow', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findUnique.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      createdByUserId: 'user-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.DAILY,
      profileId: 'cat-2',
      updatedAt: new Date('2026-02-12T09:59:00.000Z'),
    });
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });
    const analyses = {
      createScheduled: jest.fn().mockResolvedValue({ id: 'analysis-1' }),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.runNowForActor(null, 'schedule-1');

    expect(analyses.createScheduled).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: 'schedule-1', profileId: 'cat-2' }),
    );
  });

  it('logs and counts failures in runDue', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findMany.mockResolvedValue([
      {
        id: 'schedule-1',
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.STANDARD,
        frequency: ScheduleFrequency.WEEKLY,
        profileId: 'cat-2',
      },
    ]);
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });
    const analyses = {
      createScheduled: jest.fn().mockRejectedValue(new Error('boom')),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);
    const warn = jest
      .spyOn((service as any).logger, 'warn')
      .mockImplementation(() => undefined);

    const result = await service.runDue();

    expect(result).toEqual({ processed: 1, created: 0, failed: 1 });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('schedule.run.failed'),
    );
  });

  it('rejects runNow when there is an in-flight analysis for the same schedule', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findUnique.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      createdByUserId: 'user-1',
      analysisKind: AnalysisKind.DETER,
      frequency: ScheduleFrequency.DAILY,
      updatedAt: new Date('2026-02-12T09:59:00.000Z'),
    });
    prisma.analysis.findFirst.mockResolvedValue({
      id: 'analysis-running-1',
      status: 'running',
    });
    const analyses = {
      createScheduled: jest.fn(),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await expect(service.runNow('schedule-1')).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'SCHEDULE_ALREADY_RUNNING',
        analysisId: 'analysis-running-1',
      }),
    });
    expect(prisma.analysisSchedule.updateMany).not.toHaveBeenCalled();
    expect(analyses.createScheduled).not.toHaveBeenCalled();
  });
});

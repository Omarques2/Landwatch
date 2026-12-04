import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { validateEnv } from './config/config.schema';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { GlobalAuthGuard } from './auth/global-auth.guard';
import { UsersModule } from './users/users.module';
import { AdminApiKeysModule } from './admin-api-keys/admin-api-keys.module';
import { AnalysisCategoriesModule } from './analysis-categories/analysis-categories.module';
import { FarmsModule } from './farms/farms.module';
import { CarsModule } from './cars/cars.module';
import { AnalysesModule } from './analyses/analyses.module';
import { GtaModule } from './gta/gta.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { LandwatchStatusModule } from './landwatch-status/landwatch-status.module';
import { AlertsModule } from './alerts/alerts.module';
import { SchedulesModule } from './schedules/schedules.module';
import { FornecedoresModule } from './fornecedores/fornecedores.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { AdminModule } from './admin/admin.module';
import { TierModule } from './tier/tier.module';
import { GeeModule } from './gee/gee.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validate: validateEnv,
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    UsersModule,
    AdminApiKeysModule,
    AnalysisCategoriesModule,
    FarmsModule,
    CarsModule,
    AnalysesModule,
    GtaModule,
    AlertsModule,
    SchedulesModule,
    FornecedoresModule,
    AttachmentsModule,
    AdminModule,
    DashboardModule,
    LandwatchStatusModule,
    TierModule,
    GeeModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: GlobalAuthGuard }],
})
export class AppModule {}

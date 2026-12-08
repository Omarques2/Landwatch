import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Claims } from '../auth/claims.type';

/** `entraSub` prefix of users pre-registered by email (no identity yet). */
export const INVITE_SUB_PREFIX = 'invite:';

type UpsertFromClaimsOptions = {
  touchLastLoginAt?: boolean;
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private pickEmail(claims: Claims): string | null {
    const raw = claims.email;
    if (typeof raw !== 'string') return null;
    const normalized = raw.trim();
    return normalized.length > 0 ? normalized : null;
  }

  private legacyEntraSub(identityUserId: string): string {
    // Keep legacy field populated during additive migration.
    return identityUserId;
  }

  async findByIdentityUserId(identityUserId: string) {
    return this.prisma.user.findUnique({
      where: { identityUserId },
    });
  }

  async upsertFromClaims(
    claims: Claims,
    options: UpsertFromClaimsOptions = {},
  ) {
    const identityUserId = claims.sub;
    const email = this.pickEmail(claims);
    const touchLastLoginAt = options.touchLastLoginAt ?? true;
    const now = touchLastLoginAt ? new Date() : undefined;

    const existingByIdentity = await this.findByIdentityUserId(identityUserId);
    if (existingByIdentity) {
      // Avoid a write (and row lock) on every authenticated request: only
      // UPDATE when something actually changes — a new email or a lastLoginAt
      // bump. The hot path (ActiveUserGuard, touchLastLoginAt:false, unchanged
      // email) becomes read-only.
      const emailChanged = email != null && email !== existingByIdentity.email;
      if (!emailChanged && !now) {
        return existingByIdentity;
      }
      return this.prisma.user.update({
        where: { id: existingByIdentity.id },
        data: {
          email: email ?? existingByIdentity.email ?? undefined,
          ...(now ? { lastLoginAt: now } : {}),
        },
      });
    }

    if (email) {
      const existingByEmail = await this.prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: {
          id: true,
          identityUserId: true,
          entraSub: true,
          email: true,
        },
        orderBy: { createdAt: 'asc' },
      });

      if (existingByEmail) {
        if (
          existingByEmail.identityUserId &&
          existingByEmail.identityUserId !== identityUserId
        ) {
          throw new ConflictException({
            code: 'IDENTITY_USER_ID_CONFLICT',
            message: 'Email already linked to another identity',
          });
        }

        // A pre-registered row grants org access to whoever owns the email,
        // so only a verified email may claim it.
        const isInvite =
          existingByEmail.entraSub?.startsWith(INVITE_SUB_PREFIX) ?? false;
        if (isInvite && claims.emailVerified !== true) {
          throw new ForbiddenException({
            code: 'EMAIL_NOT_VERIFIED',
            message: 'Verify your email to access this account',
          });
        }

        return this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            identityUserId,
            ...(isInvite
              ? { entraSub: this.legacyEntraSub(identityUserId) }
              : {}),
            email,
            ...(now ? { lastLoginAt: now } : {}),
          },
        });
      }
    }

    return this.prisma.user.create({
      data: {
        identityUserId,
        entraSub: this.legacyEntraSub(identityUserId),
        email: email ?? undefined,
        status: claims.globalStatus,
        ...(now ? { lastLoginAt: now } : {}),
      },
    });
  }

  async listMemberships(userId: string) {
    return this.prisma.orgMembership.findMany({
      where: { userId },
      select: {
        orgId: true,
        role: true,
        org: {
          select: {
            name: true,
            slug: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}

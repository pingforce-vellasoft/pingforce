import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { IPrismaService } from '@pingforce-monorepo/shared';
import { AuditService } from '../audit/audit.service';
import { LoginHistoryService } from './login-history.service';

const SESSION_TTL_DAYS = 7; // matches refresh-token lifetime

/**
 * The portal signs itself out after 30 idle minutes. This is the server's own
 * limit, for a closed browser or a copied token. Activity is only seen when
 * the 15-minute access token is renewed, hence the extra time.
 */
const WEB_IDLE_LIMIT_MS = 60 * 60 * 1000;

/** Portal activity before this moment is too old to continue from. */
export function webIdleCutoff(): Date {
  return new Date(Date.now() - WEB_IDLE_LIMIT_MS);
}

export interface SessionMeta {
  readonly deviceId?: string;
  readonly platform?: string;
  readonly ip?: string;
  readonly userAgent?: string;
}

/**
 * Persistent session lifecycle (SessionManagement.md).
 * One session per login; refresh tokens are bound to a session; revoking a
 * session revokes its refresh tokens.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject('IPrismaService') private readonly prisma: IPrismaService,
    private readonly auditService: AuditService,
    private readonly loginHistory: LoginHistoryService,
  ) {}

  async create(
    tenantId: string,
    userId: string,
    meta: SessionMeta,
  ): Promise<string> {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + SESSION_TTL_DAYS);

    const session = await this.prisma.session.create({
      data: {
        tenantId,
        userId,
        deviceId: meta.deviceId,
        platform: meta.platform,
        ip: meta.ip,
        userAgent: meta.userAgent,
        expiresAt,
      },
    });

    void this.auditService.log({
      tenantId,
      actorId: userId,
      module: 'AUTH',
      entityName: 'session',
      entityId: session.id,
      action: 'SESSION_CREATED',
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      deviceId: meta.deviceId,
    });

    return session.id;
  }

  /** Returns true when the session may continue to be used. */
  async isActive(sessionId: string): Promise<boolean> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { revokedAt: true, expiresAt: true },
    });
    return !!session && !session.revokedAt && session.expiresAt > new Date();
  }

  /** Ends a portal session nobody used for too long. Phones are exempt. */
  async endIfIdle(sessionId: string): Promise<boolean> {
    const session = await this.prisma.session.findFirst({
      where: {
        id: sessionId,
        platform: 'WEB',
        lastActivityAt: { lt: webIdleCutoff() },
      },
      select: { tenantId: true, userId: true },
    });
    if (!session) return false;
    await this.revoke(
      session.tenantId,
      session.userId,
      sessionId,
      'IDLE_TIMEOUT',
    );
    return true;
  }

  async touch(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { lastActivityAt: new Date() },
    });
  }

  async listForUser(tenantId: string, userId: string) {
    return this.prisma.session.findMany({
      where: {
        tenantId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        NOT: { platform: 'WEB', lastActivityAt: { lt: webIdleCutoff() } },
      },
      select: {
        id: true,
        deviceId: true,
        platform: true,
        ip: true,
        userAgent: true,
        lastActivityAt: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { lastActivityAt: 'desc' },
    });
  }

  /**
   * Revokes one session of `userId` plus its refresh tokens. `actorId`
   * defaults to the owner (self-service); admins pass their own id.
   */
  async revoke(
    tenantId: string,
    userId: string,
    sessionId: string,
    reason: string,
    actorId: string = userId,
  ): Promise<void> {
    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, tenantId, userId },
      select: { id: true, platform: true, deviceId: true },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    const now = new Date();
    // The phone stops receiving this user's notifications, unless they have
    // another login on it. Sessions from before phones were linked have no
    // deviceId: then any other phone login keeps the addresses.
    const phone = session.deviceId ? { deviceId: session.deviceId } : {};
    const endsPush =
      session.platform !== 'WEB' &&
      (await this.prisma.session.count({
        where: {
          tenantId,
          userId,
          id: { not: sessionId },
          platform: { not: 'WEB' },
          revokedAt: null,
          expiresAt: { gt: now },
          ...phone,
        },
      })) === 0;
    await this.prisma.$transaction([
      this.prisma.session.update({
        where: { id: sessionId },
        data: { revokedAt: now, revokeReason: reason },
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: now, revokeReason: reason },
      }),
      ...(endsPush
        ? [this.prisma.deviceToken.deleteMany({ where: { userId, ...phone } })]
        : []),
    ]);

    this.loginHistory.markLogout(sessionId);

    void this.auditService.log({
      tenantId,
      actorId,
      module: 'AUTH',
      entityName: 'session',
      entityId: sessionId,
      action: 'SESSION_REVOKED',
      newValue: { reason },
    });
  }

  /** Revokes every session + refresh token for the user (logout-all, password reset, replay response). */
  async revokeAllForUser(
    tenantId: string,
    userId: string,
    reason: string,
    actorId: string = userId,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.session.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: reason },
      }),
      this.prisma.refreshToken.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: reason },
      }),
      this.prisma.deviceToken.deleteMany({ where: { userId } }),
    ]);

    this.loginHistory.markLogoutAll(tenantId, userId);

    void this.auditService.log({
      tenantId,
      actorId,
      module: 'AUTH',
      entityName: 'session',
      entityId: userId,
      action: 'ALL_SESSIONS_REVOKED',
      severity: reason === 'TOKEN_REPLAY' ? 'CRITICAL' : 'MEDIUM',
      newValue: { reason },
    });
  }
}

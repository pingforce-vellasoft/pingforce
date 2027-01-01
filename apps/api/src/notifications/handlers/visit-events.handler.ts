import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import { IPrismaService } from '@pingforce-monorepo/shared';
import {
  VisitAssignedEvent,
  VisitStatusChangedEvent,
} from '../../visits/events/impl';
import { InAppNotificationService } from '../in-app-notification.service';
import { NotificationsService } from '../notifications.service';

/**
 * Visit notification routing (3.2 VISIT_MANAGEMENT.md §9, 3.6 EVENT_CATALOG).
 * Templates (per-tenant NotificationTemplate rows): VISIT_ASSIGNED,
 * VISIT_COMPLETED, VISIT_REJECTED — missing/inactive templates are logged
 * and skipped by NotificationsService. The same news goes to the in-app list;
 * a cancelled visit is told there only, to the employee who would have gone.
 */
@EventsHandler(VisitAssignedEvent)
export class VisitAssignedHandler implements IEventHandler<VisitAssignedEvent> {
  private readonly logger = new Logger(VisitAssignedHandler.name);

  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly inApp: InAppNotificationService,
    @Inject('IPrismaService') private readonly prisma: IPrismaService,
  ) {}

  async handle(event: VisitAssignedEvent) {
    this.logger.log(
      `VisitAssignedEvent for visit ${event.visitNumber} → employee ${event.employeeId}`,
    );
    // Recipient is the assigned employee's linked user account
    const employee = await this.prisma.employee.findFirst({
      where: {
        id: event.employeeId,
        tenantId: event.tenantId,
        deletedAt: null,
      },
      select: { userId: true },
    });
    if (!employee?.userId) return;

    await this.notificationsService.sendEmail(
      event.tenantId,
      employee.userId,
      'VISIT_ASSIGNED',
      { visitNumber: event.visitNumber, purpose: event.purpose },
    );
    await this.inApp.create({
      tenantId: event.tenantId,
      recipientId: employee.userId,
      category: 'VISIT',
      title: 'Visit assigned to you',
      body: `Visit ${event.visitNumber}: ${event.purpose}`,
      deepLinkRoute: `/visits/${event.visitId}`,
    });
  }
}

@EventsHandler(VisitStatusChangedEvent)
export class VisitStatusChangedHandler
  implements IEventHandler<VisitStatusChangedEvent>
{
  private readonly logger = new Logger(VisitStatusChangedHandler.name);

  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly inApp: InAppNotificationService,
    @Inject('IPrismaService') private readonly prisma: IPrismaService,
  ) {}

  async handle(event: VisitStatusChangedEvent) {
    this.logger.log(
      `VisitStatusChangedEvent for visit ${event.visitNumber}: ${event.newStatus}`,
    );
    if (event.newStatus === 'CANCELLED') {
      await this.tellEmployeeCancelled(event);
      return;
    }

    // Planner/creator is notified when execution finishes or is refused
    if (!event.createdBy) return;

    if (event.newStatus === 'COMPLETED') {
      await this.notificationsService.sendEmail(
        event.tenantId,
        event.createdBy,
        'VISIT_COMPLETED',
        { visitNumber: event.visitNumber, status: event.newStatus },
      );
      await this.tellPlanner(
        event,
        event.createdBy,
        'Visit completed',
        'has been completed',
      );
    } else if (event.newStatus === 'REJECTED') {
      await this.notificationsService.sendEmail(
        event.tenantId,
        event.createdBy,
        'VISIT_REJECTED',
        { visitNumber: event.visitNumber, status: event.newStatus },
      );
      await this.tellPlanner(
        event,
        event.createdBy,
        'Visit declined',
        'was declined',
      );
    }
  }

  private async tellPlanner(
    event: VisitStatusChangedEvent,
    recipientId: string,
    title: string,
    what: string,
  ): Promise<void> {
    await this.inApp.create({
      tenantId: event.tenantId,
      recipientId,
      category: 'VISIT',
      title,
      body: `Visit ${event.visitNumber} ${what}.`,
      deepLinkRoute: `/visits/${event.visitId}`,
    });
  }

  private async tellEmployeeCancelled(
    event: VisitStatusChangedEvent,
  ): Promise<void> {
    if (!event.employeeId) return;
    const employee = await this.prisma.employee.findFirst({
      where: {
        id: event.employeeId,
        tenantId: event.tenantId,
        deletedAt: null,
      },
      select: { userId: true },
    });
    if (!employee?.userId) return;
    await this.inApp.create({
      tenantId: event.tenantId,
      recipientId: employee.userId,
      category: 'VISIT',
      title: 'Visit cancelled',
      body: `Visit ${event.visitNumber} has been cancelled.`,
      deepLinkRoute: `/visits/${event.visitId}`,
    });
  }
}

export const VisitEventsHandler = [
  VisitAssignedHandler,
  VisitStatusChangedHandler,
];

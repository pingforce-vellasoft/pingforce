import {
  VisitAssignedEvent,
  VisitStatusChangedEvent,
} from '../../visits/events/impl';
import {
  VisitAssignedHandler,
  VisitStatusChangedHandler,
} from './visit-events.handler';

function setup(userId: string | null = 'user-1') {
  const notifications = { sendEmail: jest.fn().mockResolvedValue(undefined) };
  const inApp = { create: jest.fn().mockResolvedValue(undefined) };
  const prisma = {
    employee: { findFirst: jest.fn().mockResolvedValue({ userId }) },
  };
  return {
    inApp,
    prisma,
    assigned: new VisitAssignedHandler(
      notifications as never,
      inApp as never,
      prisma as never,
    ),
    changed: new VisitStatusChangedHandler(
      notifications as never,
      inApp as never,
      prisma as never,
    ),
  };
}

const change = (status: string) =>
  new VisitStatusChangedEvent('t1', 'v1', 'V-1', status, 'planner', 'emp-1');

describe('visit notifications', () => {
  it('tells the assigned employee in the app, within the tenant', async () => {
    const { assigned, inApp, prisma } = setup();
    await assigned.handle(
      new VisitAssignedEvent('t1', 'v1', 'V-1', 'Repair', 'emp-1'),
    );
    expect(prisma.employee.findFirst.mock.calls[0][0].where).toEqual({
      id: 'emp-1',
      tenantId: 't1',
      deletedAt: null,
    });
    expect(inApp.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't1',
        recipientId: 'user-1',
        deepLinkRoute: '/visits/v1',
      }),
    );
  });

  it.each(['COMPLETED', 'REJECTED'])('tells the planner: %s', async (s) => {
    const { changed, inApp } = setup();
    await changed.handle(change(s));
    expect(inApp.create).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'planner' }),
    );
  });

  it('tells the employee, not the planner, about a cancellation', async () => {
    const { changed, inApp } = setup();
    await changed.handle(change('CANCELLED'));
    expect(inApp.create).toHaveBeenCalledTimes(1);
    expect(inApp.create).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'user-1' }),
    );
  });

  it('stays quiet for other steps and for employees without an account', async () => {
    const { assigned, changed, inApp } = setup(null);
    await changed.handle(change('ACCEPTED'));
    await changed.handle(change('CANCELLED'));
    await assigned.handle(
      new VisitAssignedEvent('t1', 'v1', 'V-1', 'Repair', 'emp-1'),
    );
    expect(inApp.create).not.toHaveBeenCalled();
  });
});

import { IPrismaService } from '@pingforce-monorepo/shared';
import { NetworkMapService } from './map.service';

const olte = {
  id: 'o1',
  code: 'OLT-1',
  name: 'One',
  status: 'ACTIVE',
  totalPorts: 8,
  usedPorts: 1,
  latitude: 1 as number | null,
  longitude: 1 as number | null,
};

const conn = (over: Record<string, unknown>): Record<string, unknown> => ({
  connectionCode: 'C',
  nodeType: 'CUSTOMER',
  status: 'ACTIVE',
  olteId: 'o1',
  parentConnectionId: null,
  assignedEmployeeId: null,
  installationDate: null,
  customer: null,
  parentConnection: null,
  ...over,
});

interface Collection {
  features: {
    geometry: { type: string; coordinates: unknown };
    properties: { id: string };
  }[];
}

describe('NetworkMapService.getMap', () => {
  const prisma = {
    olte: { findMany: jest.fn() },
    networkConnection: { findMany: jest.fn() },
  };
  const service = new NetworkMapService(prisma as unknown as IPrismaService);

  beforeEach(() => jest.resetAllMocks());

  it('starts a line at the nearest located ancestor, past a junction without one', async () => {
    prisma.olte.findMany.mockResolvedValue([olte]);
    prisma.networkConnection.findMany
      .mockResolvedValueOnce([
        conn({
          id: 'c',
          path: 'root.junction.c',
          latitude: 5,
          longitude: 5,
          parentConnectionId: 'junction',
          parentConnection: { id: 'junction', latitude: null, longitude: null },
        }),
      ])
      .mockResolvedValueOnce([{ id: 'root', latitude: 3, longitude: 4 }]);

    const map = (await service.getMap('t1', {})) as Collection;

    const line = map.features.find((f) => f.geometry.type === 'LineString');
    expect(line?.geometry.coordinates).toEqual([
      [4, 3],
      [5, 5],
    ]);
    expect(
      prisma.networkConnection.findMany.mock.calls[1][0].where,
    ).toMatchObject({ tenantId: 't1', id: { in: ['junction', 'root'] } });
  });

  it('shows the connections of an OLTE that has no location itself', async () => {
    prisma.olte.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'o1' }]);
    prisma.networkConnection.findMany.mockResolvedValueOnce([
      conn({ id: 'c', path: 'c', latitude: 5, longitude: 5 }),
    ]);

    const map = (await service.getMap('t1', { olteId: 'o1' })) as Collection;

    expect(map.features.map((f) => f.properties.id)).toEqual(['c']);
    expect(
      prisma.networkConnection.findMany.mock.calls[0][0].where.olteId,
    ).toEqual({ in: ['o1'] });
  });

  it('leaves out an OLTE without a location in the employee view', async () => {
    prisma.olte.findMany.mockResolvedValue([
      { ...olte, latitude: null, longitude: null },
    ]);
    prisma.networkConnection.findMany.mockResolvedValue([]);
    const map = (await service.getAssignedMap('t1', 'u1')) as Collection;
    expect(map.features).toEqual([]);
  });
});

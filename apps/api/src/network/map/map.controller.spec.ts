import { NetworkMapController } from './map.controller';

describe('NetworkMapController.getFilters', () => {
  const user = { userId: 'u1' } as never;
  const build = (allowed: boolean) => {
    const rbac = { hasPermission: jest.fn().mockResolvedValue(allowed) };
    const maps = { getFilters: jest.fn().mockResolvedValue({ oltes: [] }) };
    return {
      rbac,
      controller: new NetworkMapController(maps as never, rbac as never),
    };
  };

  it.each([true, false])(
    'tells the app whether the whole map may be viewed (%s)',
    async (allowed) => {
      const { controller, rbac } = build(allowed);
      await expect(controller.getFilters('t1', user)).resolves.toEqual({
        oltes: [],
        canViewAll: allowed,
      });
      expect(rbac.hasPermission).toHaveBeenCalledWith('u1', 'NETWORK', 'READ');
    },
  );
});

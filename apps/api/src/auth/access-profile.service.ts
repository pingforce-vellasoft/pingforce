import { Injectable } from '@nestjs/common';
import { NetworkFeatureGuard } from '../network/guards/network-feature.guard';
import { RbacService } from '../rbac/rbac.service';

/** Granted permissions as `MODULE:ACTION`, each with its data scope. */
export type PermissionMap = Record<string, string>;

const NETWORK_READS = ['NETWORK:READ', 'NETWORK:READ_OWN'];

/**
 * What a staff login may do, for the portal's menu, pages and buttons. This
 * only decides what is shown: RbacGuard still checks every request.
 */
@Injectable()
export class AccessProfileService {
  constructor(
    private readonly rbac: RbacService,
    private readonly networkFeature: NetworkFeatureGuard,
  ) {}

  async permissionsFor(user: {
    userId: string;
    tenantId: string;
    roleCode?: string;
  }): Promise<PermissionMap> {
    const permissions = await this.rbac.listPermissions(user.userId);
    if (!Object.keys(permissions).some((key) => key.startsWith('NETWORK:')))
      return permissions;

    // The Connection Map has a switch and a ceiling of its own, on top of the
    // role. Without this the menu would lead to a refused page.
    const access = await this.networkFeature.accessLevelFor(user);
    if (access === 'FULL') return permissions;
    return Object.fromEntries(
      Object.entries(permissions).filter(
        ([key]) =>
          !key.startsWith('NETWORK:') ||
          (access === 'VIEW' && NETWORK_READS.includes(key)),
      ),
    );
  }
}

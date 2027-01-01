import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { EmployeeRepository, IPrismaService } from '@pingforce-monorepo/shared';
import { PaginationDto } from '@pingforce-monorepo/dto';
import { RbacService } from '../rbac/rbac.service';
import {
  isOfficeRoleCode,
  syncSystemRolePermissions,
} from '../rbac/permission-catalog';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Generates a human-readable temporary password: 4 random bytes rendered as a
 * base32-ish uppercase token plus digits, e.g. "PF-7K3QD9M2". Shown to the
 * admin once at creation and re-generated on invite; never stored in plaintext.
 */
function generateTempPassword(): string {
  const raw = randomBytes(6).toString('base64url').replace(/[-_]/g, '');
  return `PF-${raw.slice(0, 8).toUpperCase()}`;
}

@Injectable()
export class EmployeeService {
  constructor(
    private readonly employeeRepository: EmployeeRepository,
    private readonly rbacService: RbacService,
    @Inject('IPrismaService') private readonly prisma: IPrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(tenantId: string, createEmployeeDto: CreateEmployeeDto) {
    const { roleId, ...employeeData } = createEmployeeDto;
    await this.assertReferences(tenantId, employeeData);

    const basePayload = {
      ...employeeData,
      joiningDate: employeeData.joiningDate
        ? new Date(employeeData.joiningDate)
        : undefined,
    };

    // No role requested → plain employee record (no login account).
    if (!roleId) {
      await this.assertEmailFree(tenantId, employeeData.primaryEmail);
      await this.assertCodeFree(tenantId, employeeData.employeeCode);
      return await this.employeeRepository.create(tenantId, basePayload);
    }

    // Role requested → provision a login User + Employee atomically.
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, tenantId },
    });
    if (!role) {
      throw new BadRequestException('Selected role not found for this tenant');
    }

    if (!employeeData.primaryEmail) {
      throw new BadRequestException(
        'A primary email is required to provision a login account for the employee',
      );
    }

    // No deletedAt filter on purpose: the DB uniques ([tenantId, email],
    // [tenantId, phone], [tenantId, clientCode]) still cover soft-deleted rows,
    // so skipping them here would let a create sail past this check and fail on
    // a P2002 instead of a readable 400.
    const existingUser = await this.prisma.user.findFirst({
      where: {
        tenantId,
        OR: [
          { email: employeeData.primaryEmail },
          { clientCode: employeeData.employeeCode },
          ...(employeeData.primaryMobile
            ? [{ phone: employeeData.primaryMobile }]
            : []),
        ],
      },
      select: { email: true, clientCode: true },
    });
    if (existingUser) {
      const conflict =
        existingUser.email === employeeData.primaryEmail
          ? 'email'
          : existingUser.clientCode === employeeData.employeeCode
            ? 'employee code'
            : 'phone number';
      throw new BadRequestException(
        `A user with this ${conflict} already exists in this tenant`,
      );
    }
    await this.assertEmailFree(tenantId, employeeData.primaryEmail);
    await this.assertCodeFree(tenantId, employeeData.employeeCode);

    // Keep system-role permissions in sync (mirrors auth registration path).
    if (role.isSystem && role.code) {
      await syncSystemRolePermissions(this.prisma, role.id, role.code);
    }

    const tempPassword = generateTempPassword();
    const passwordHash = await argon2.hash(tempPassword);

    const employee = await this.prisma.$transaction(async (tx: any) => {
      const user = await tx.user.create({
        data: {
          tenantId,
          roleId: role.id,
          email: employeeData.primaryEmail,
          phone: employeeData.primaryMobile ?? undefined,
          passwordHash,
          status: 'ACTIVE',
          // The temporary password is shown to the admin once; the employee
          // must replace it at first sign-in (enforced by RbacGuard).
          mustChangePassword: true,
          clientCode: employeeData.employeeCode,
          profile: {
            create: {
              firstName: employeeData.firstName,
              lastName: employeeData.lastName,
            },
          },
        },
      });

      return await tx.employee.create({
        data: {
          ...basePayload,
          tenantId,
          userId: user.id,
          // Office roles (admins, managers) punch attendance but are never
          // tracked; everyone else is field staff. Derived from the role code
          // at provisioning so the tracking ingest gate is correct without an
          // admin having to toggle the flag — unless the request set it
          // explicitly, which wins. Editable later via update().
          isFieldStaff:
            employeeData.isFieldStaff ?? !isOfficeRoleCode(role.code),
        },
      });
    });

    // tempPassword surfaced once to the admin UI; never persisted or re-shown.
    return { ...employee, tempPassword };
  }

  /**
   * Re-issues a temporary password for the employee's login account and emails
   * the workspace (tenant) code + credentials + admin login URL. Only works for
   * employees that have a provisioned User account.
   */
  async invite(tenantId: string, id: string, requesterUserId: string) {
    await this.assertInScope(tenantId, requesterUserId, id, 'UPDATE');
    const employee = await this.prisma.employee.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: { user: true },
    });
    if (!employee) {
      throw new NotFoundException(`Employee with ID ${id} not found`);
    }
    if (!employee.userId || !employee.user) {
      throw new BadRequestException(
        'This employee has no login account. Assign a role first.',
      );
    }
    if (!employee.user.email) {
      throw new BadRequestException(
        'This employee has no email address to send the invite to',
      );
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { code: true, name: true },
    });

    const tempPassword = generateTempPassword();
    const passwordHash = await argon2.hash(tempPassword);

    // Rotate tokenVersion so any prior sessions are invalidated on reset.
    await this.prisma.user.update({
      where: { id: employee.userId },
      // A re-sent invite is a new temporary password: force the change again.
      // Status is left alone so an invite never reactivates a deactivated
      // employee's login.
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
        mustChangePassword: true,
      },
    });

    await this.deliverInvite(
      tenantId,
      employee.user.email,
      employee.firstName,
      tenant?.code ?? '',
      tenant?.name ?? 'PingForce',
      tempPassword,
    );

    return {
      message: 'Invite sent',
      email: employee.user.email,
      workspaceId: tenant?.code ?? '',
    };
  }

  private async deliverInvite(
    tenantId: string,
    email: string,
    firstName: string,
    workspaceCode: string,
    workspaceName: string,
    tempPassword: string,
  ): Promise<void> {
    const baseUrl = process.env.ADMIN_WEB_URL ?? 'https://admin.pingforce.in';
    await this.notifications.sendRawEmail(
      email,
      `You have been invited to ${workspaceName} on PingForce`,
      `<p>Hello ${firstName},</p>
       <p>An account has been created for you on the PingForce workspace
       <strong>${workspaceName}</strong>.</p>
       <p>Use the following credentials to sign in:</p>
       <ul>
         <li><strong>Workspace ID:</strong> ${workspaceCode}</li>
         <li><strong>Email:</strong> ${email}</li>
         <li><strong>Temporary password:</strong> ${tempPassword}</li>
       </ul>
       <p>Sign in here: <a href="${baseUrl}">${baseUrl}</a></p>
       <p>You will be asked to change your password after first sign-in.</p>`,
      tenantId,
    );
  }

  async findAll(
    tenantId: string,
    requesterUserId: string,
    pagination: PaginationDto = {},
  ) {
    // Data scope (DataScope.md §9 "Users"): employees see self, managers
    // their team, tenant admins the whole tenant.
    const scope = await this.rbacService.resolveScopeIds(
      tenantId,
      requesterUserId,
      'EMPLOYEES',
      ['READ'],
    );
    const scopeWhere = this.rbacService.employeeScopeWhere(scope, 'id');
    if (scopeWhere === null) return [];

    // Default fallback standardize via DTO, but we enforce limit here just in case
    const limit = Math.min(pagination.take || 50, 100);
    return await this.employeeRepository.findAllWithRelations(
      tenantId,
      limit,
      pagination.cursor,
      scopeWhere,
    );
  }

  async findOne(tenantId: string, id: string, requesterUserId: string) {
    await this.assertInScope(tenantId, requesterUserId, id, 'READ');
    const employee = await this.employeeRepository.findOneWithRelations(
      tenantId,
      id,
    );

    if (!employee) {
      throw new NotFoundException(`Employee with ID ${id} not found`);
    }

    return employee;
  }

  async update(
    tenantId: string,
    id: string,
    updateEmployeeDto: UpdateEmployeeDto,
    requesterUserId: string,
  ) {
    await this.assertInScope(tenantId, requesterUserId, id, 'UPDATE');
    // roleId is create-only (provisions a login account); never an Employee column.
    const { roleId: _roleId, ...updatable } = updateEmployeeDto;
    const payload = {
      ...updatable,
      // null empties the date, a missing one keeps it.
      joiningDate: updatable.joiningDate
        ? new Date(updatable.joiningDate)
        : updatable.joiningDate,
    };

    if (
      updatable.employmentStatus !== undefined &&
      updatable.employmentStatus !== 'ACTIVE'
    ) {
      await this.assertNotSelf(tenantId, id, requesterUserId, 'deactivate');
    }
    await this.assertReferences(tenantId, updatable, id);
    if (updatable.primaryEmail) {
      await this.assertEmailFree(tenantId, updatable.primaryEmail, id);
    }

    const updated = await this.employeeRepository.update(tenantId, id, payload);
    if (updatable.employmentStatus !== undefined) {
      await this.syncLogin(
        tenantId,
        id,
        updatable.employmentStatus === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      );
    }
    return updated;
  }

  async remove(tenantId: string, id: string, requesterUserId: string) {
    await this.assertInScope(tenantId, requesterUserId, id, 'DELETE');
    await this.assertNotSelf(tenantId, id, requesterUserId, 'delete');
    // Read the login before the soft delete hides the employee row.
    await this.syncLogin(tenantId, id, 'INACTIVE');
    return await this.employeeRepository.delete(tenantId, id);
  }

  /** Every linked record must belong to the tenant; the FK alone allows any. */
  private async assertReferences(
    tenantId: string,
    data: Partial<CreateEmployeeDto>,
    employeeId?: string,
  ): Promise<void> {
    // `deletedAt: {}` includes deleted records: an edit re-sends the current
    // manager, and that person leaving must not block every later edit.
    const query = (id: string) => ({
      where: { id, tenantId, deletedAt: {} },
      select: { id: true },
    });
    const lookups: Partial<
      Record<keyof CreateEmployeeDto, (id: string) => Promise<unknown>>
    > = {
      companyId: (id) => this.prisma.company.findFirst(query(id)),
      departmentId: (id) => this.prisma.department.findFirst(query(id)),
      designationId: (id) => this.prisma.designation.findFirst(query(id)),
      branchId: (id) => this.prisma.branch.findFirst(query(id)),
      teamId: (id) => this.prisma.team.findFirst(query(id)),
      reportingManagerId: (id) => this.prisma.employee.findFirst(query(id)),
      userId: (id) => this.prisma.user.findFirst(query(id)),
    };
    if (employeeId && data.reportingManagerId === employeeId) {
      throw new BadRequestException('An employee cannot report to themselves');
    }
    await Promise.all(
      Object.entries(lookups).map(async ([field, lookup]) => {
        const id = data[field as keyof CreateEmployeeDto];
        if (typeof id === 'string' && id && !(await lookup(id))) {
          throw new BadRequestException(`Invalid ${field} for this tenant`);
        }
      }),
    );
  }

  /** An admin who removes their own access cannot give it back. */
  private async assertNotSelf(
    tenantId: string,
    employeeId: string,
    requesterUserId: string,
    action: 'deactivate' | 'delete',
  ): Promise<void> {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: { userId: true },
    });
    if (employee?.userId === requesterUserId) {
      throw new BadRequestException(`You cannot ${action} your own account`);
    }
  }

  /** Codes of deleted employees stay taken: their records keep them. */
  private async assertCodeFree(
    tenantId: string,
    employeeCode: string,
  ): Promise<void> {
    const taken = await this.prisma.employee.findFirst({
      where: {
        tenantId,
        employeeCode,
        // An explicit filter, so that deleted rows are not left out.
        deletedAt: {},
      },
      select: { id: true },
    });
    if (taken) {
      throw new ConflictException(
        `Employee code ${employeeCode} is already used in this workspace, maybe by a deleted employee`,
      );
    }
  }

  /**
   * One email belongs to one person in a workspace. The database only enforces
   * this for logins, so an employee without a login could take an address that
   * is already in use. On an update, an unchanged email is not checked again:
   * other edits to a record that was already a duplicate must still work.
   */
  private async assertEmailFree(
    tenantId: string,
    email: string | undefined,
    employeeId?: string,
  ): Promise<void> {
    if (!email) return;
    const sameEmail = { equals: email, mode: 'insensitive' as const };
    let ownUserId: string | null = null;
    if (employeeId) {
      const current = await this.prisma.employee.findFirst({
        where: { id: employeeId, tenantId },
        select: { primaryEmail: true, userId: true },
      });
      if (current?.primaryEmail?.toLowerCase() === email.toLowerCase()) return;
      ownUserId = current?.userId ?? null;
    }
    const [employee, user] = await Promise.all([
      this.prisma.employee.findFirst({
        where: {
          tenantId,
          primaryEmail: sameEmail,
          deletedAt: null,
          ...(employeeId && { id: { not: employeeId } }),
        },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: {
          tenantId,
          email: sameEmail,
          deletedAt: null,
          ...(ownUserId && { id: { not: ownUserId } }),
        },
        select: { id: true },
      }),
    ]);
    if (employee || user) {
      throw new ConflictException(
        'This email address is already used by another person in this workspace',
      );
    }
  }

  /**
   * Keeps the employee's login in step with the employee record. Deleting or
   * deactivating an employee used to leave their User ACTIVE, so a removed
   * employee could still sign in and use every permission of their role.
   * Deactivation also bumps tokenVersion so open sessions end at once.
   */
  private async syncLogin(
    tenantId: string,
    employeeId: string,
    status: 'ACTIVE' | 'INACTIVE',
  ): Promise<void> {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: { userId: true },
    });
    if (!employee?.userId) return;
    await this.prisma.user.updateMany({
      where: { id: employee.userId, tenantId },
      data:
        status === 'INACTIVE'
          ? { status, tokenVersion: { increment: 1 } }
          : { status },
    });
  }

  /**
   * Single-record routes honour the same data scope as the list
   * (DataScope.md §9 "Users"): a custom role granted EMPLOYEES at TEAM or OWN
   * scope must not read, edit, delete or re-invite an employee outside it by
   * guessing the id. Out of scope answers 404, like a missing record, so ids
   * outside the scope are not confirmed to exist.
   */
  private async assertInScope(
    tenantId: string,
    requesterUserId: string,
    id: string,
    action: 'READ' | 'UPDATE' | 'DELETE',
  ): Promise<void> {
    const scope = await this.rbacService.resolveScopeIds(
      tenantId,
      requesterUserId,
      'EMPLOYEES',
      [action],
    );
    if (scope.kind === 'ALL') return;
    if (scope.kind === 'IDS' && scope.employeeIds.includes(id)) return;
    throw new NotFoundException(`Employee with ID ${id} not found`);
  }
}

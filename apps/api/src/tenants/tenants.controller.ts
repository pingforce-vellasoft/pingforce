import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TenantsService } from './tenants.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../rbac/guards/rbac.guard';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';

interface AuthRequest {
  user: { userId: string; tenantId: string };
}

import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateProvisioningDto } from './dto/update-provisioning.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';
@Controller('tenants')
@UseGuards(JwtAuthGuard, RbacGuard)
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get()
  @RequirePermission('platform', 'manage')
  async findAll() {
    return this.tenantsService.findAll();
  }

  @Post()
  @RequirePermission('platform', 'manage')
  async create(@Body() body: CreateTenantDto) {
    return this.tenantsService.create(body);
  }

  @Get(':id')
  @RequirePermission('platform', 'manage')
  async findOne(@Param('id') id: string) {
    return this.tenantsService.findOne(id);
  }

  @Post(':id/resend-invite')
  @RequirePermission('platform', 'manage')
  async resendInvite(@Param('id') id: string) {
    return this.tenantsService.resendWelcomeInvite(id);
  }

  /**
   * Manually activate a PROVISIONING (self-signup) tenant, bypassing the email
   * verification code. Super-admin only.
   */
  @Post(':id/activate')
  @RequirePermission('platform', 'manage')
  async activate(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.tenantsService.activateTenant(id, req.user?.userId);
  }

  @Patch(':id/provisioning')
  @RequirePermission('platform', 'manage')
  async updateProvisioning(
    @Param('id') id: string,
    @Body() body: UpdateProvisioningDto,
  ) {
    return this.tenantsService.updateProvisioning(
      id,
      body.isAttendanceEnabled,
      body.maxFieldStaff ?? null,
    );
  }

  @Patch(':id')
  @RequirePermission('platform', 'manage')
  async update(@Param('id') id: string, @Body() body: UpdateTenantDto) {
    return this.tenantsService.update(id, body);
  }

  @Delete(':id')
  @RequirePermission('platform', 'manage')
  async remove(@Param('id') id: string) {
    return this.tenantsService.delete(id);
  }
}

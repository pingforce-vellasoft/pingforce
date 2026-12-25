import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Put,
  Param,
  Delete,
  UseGuards,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import { LeadService } from './lead.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { ConvertLeadDto } from './dto/convert-lead.dto';
import { SyncLeadsDto } from './dto/sync-leads.dto';
import { UpdateLeadStageDto } from './dto/update-lead-stage.dto';
import { UpdateLeadOwnerDto } from './dto/update-lead-owner.dto';
import {
  CreatePipelineStageDto,
  RenamePipelineStageDto,
  ReorderPipelineStagesDto,
} from './dto/pipeline-stage.dto';
import { PipelineStageService } from './pipeline-stage.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../rbac/guards/rbac.guard';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  CurrentTenant,
  CurrentUser,
  CurrentUserContext,
} from '@pingforce-monorepo/shared';
import { queryInt } from '../common/utils/query-int';

@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('leads')
export class LeadController {
  constructor(
    private readonly leadService: LeadService,
    private readonly pipelineStageService: PipelineStageService,
  ) {}

  @Post()
  @RequirePermission('LEADS', 'CREATE')
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() createLeadDto: CreateLeadDto,
  ) {
    return this.leadService.create(tenantId, user.userId, createLeadDto);
  }

  @Post('sync')
  @RequirePermission('LEADS', 'CREATE')
  sync(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: SyncLeadsDto,
  ) {
    return this.leadService.syncLeads(tenantId, user.userId, dto);
  }

  @Get()
  @RequirePermission('LEADS', 'READ')
  findAll(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Query('cursor') cursor?: string,
    @Query('take') take?: string,
  ) {
    return this.leadService.findAll(
      tenantId,
      user.userId,
      cursor,
      queryInt('take', take),
    );
  }

  @Get('pipeline')
  @RequirePermission('LEADS', 'READ')
  getPipeline(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Query('cursor') cursor?: string,
    @Query('take') take?: string,
  ) {
    return this.leadService.getPipeline(
      tenantId,
      user.userId,
      cursor,
      queryInt('take', take),
    );
  }

  /** Board columns; seeds the default stages for a tenant that has none. */
  @Get('stages')
  @RequirePermission('LEADS', 'READ')
  listStages(@CurrentTenant() tenantId: string) {
    return this.leadService.listStages(tenantId);
  }

  /** 3.4 SALES_PIPELINE.md §4: tenants add, rename, reorder, remove stages. */
  @Post('stages')
  @RequirePermission('LEADS', 'UPDATE')
  createStage(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: CreatePipelineStageDto,
  ) {
    return this.pipelineStageService.create(tenantId, user.userId, dto.name);
  }

  @Put('stages/order')
  @RequirePermission('LEADS', 'UPDATE')
  reorderStages(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: ReorderPipelineStagesDto,
  ) {
    return this.pipelineStageService.reorder(
      tenantId,
      user.userId,
      dto.stageIds,
    );
  }

  @Patch('stages/:stageId')
  @RequirePermission('LEADS', 'UPDATE')
  renameStage(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: CurrentUserContext,
    @Param('stageId', ParseUUIDPipe) stageId: string,
    @Body() dto: RenamePipelineStageDto,
  ) {
    return this.pipelineStageService.rename(
      tenantId,
      stageId,
      user.userId,
      dto.name,
    );
  }

  /** Only empty stages can be removed (409 while leads are in it). */
  @Delete('stages/:stageId')
  @RequirePermission('LEADS', 'UPDATE')
  removeStage(
    @CurrentTenant() tenantId: string,
    @Param('stageId', ParseUUIDPipe) stageId: string,
  ) {
    return this.pipelineStageService.remove(tenantId, stageId);
  }

  @Get(':id')
  @RequirePermission('LEADS', 'READ')
  findOne(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
  ) {
    return this.leadService.findOne(tenantId, id, user.userId);
  }

  @Patch(':id')
  @RequirePermission('LEADS', 'UPDATE')
  update(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() updateLeadDto: UpdateLeadDto,
  ) {
    return this.leadService.update(tenantId, id, user.userId, updateLeadDto);
  }

  @Patch(':id/assign')
  @RequirePermission('LEADS', 'UPDATE')
  assignOwner(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: UpdateLeadOwnerDto,
  ) {
    return this.leadService.assignOwner(
      tenantId,
      id,
      user.userId,
      dto.ownerUserId,
    );
  }

  @Patch(':id/stage')
  @RequirePermission('LEADS', 'UPDATE')
  updateStage(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: UpdateLeadStageDto,
  ) {
    return this.leadService.updateStage(
      tenantId,
      id,
      user.userId,
      dto.pipelineStageId,
    );
  }

  @Post(':id/convert')
  @RequirePermission('LEADS', 'CONVERT')
  convert(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
    @Body() dto: ConvertLeadDto,
  ) {
    return this.leadService.convert(tenantId, id, user.userId, dto);
  }

  @Delete(':id')
  @RequirePermission('LEADS', 'DELETE')
  remove(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserContext,
  ) {
    return this.leadService.remove(tenantId, id, user.userId);
  }
}

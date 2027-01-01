import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class UpdateProvisioningDto {
  @IsBoolean()
  readonly isAttendanceEnabled!: boolean;

  /** Empty means no limit. */
  @IsOptional()
  @IsInt()
  @Min(1)
  readonly maxFieldStaff?: number | null;
}

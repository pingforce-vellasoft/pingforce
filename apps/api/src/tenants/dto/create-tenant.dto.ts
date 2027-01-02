import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

const hasText = (_: unknown, value: unknown): boolean =>
  value !== undefined && value !== null && value !== '';

/** What a Super Admin sends to open a workspace. Blank optional fields pass. */
export class CreateTenantDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  readonly name!: string;

  /** Receives the sign-in details, so it has to be a real address. */
  @IsEmail()
  @MaxLength(200)
  readonly adminEmail!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  readonly adminPassword?: string;

  @ValidateIf(hasText)
  @Matches(/^[A-Za-z0-9_-]{3,20}$/, {
    message: 'code must be 3 to 20 letters, digits, - or _',
  })
  readonly code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  readonly legalName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  readonly industry?: string;

  @ValidateIf(hasText)
  @IsEmail()
  @MaxLength(200)
  readonly contactEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  readonly contactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  readonly country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  readonly currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  readonly subscriptionPlan?: string;

  @ValidateIf(hasText)
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'themeColor must be #RRGGBB' })
  readonly themeColor?: string;

  @IsOptional()
  @IsBoolean()
  readonly isAttendanceEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  readonly maxFieldStaff?: number | null;
}

import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  IsDateString,
  IsEnum,
  IsBoolean,
} from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

export class CreateEmployeeDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  employeeCode!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @IsString()
  @IsOptional()
  middleName?: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @IsString()
  @IsOptional()
  displayName?: string;

  @IsEmail()
  @IsOptional()
  primaryEmail?: string;

  @IsString()
  @IsOptional()
  primaryMobile?: string;

  // Master Data Relations
  @IsString()
  @IsOptional()
  companyId?: string;

  @IsString()
  @IsOptional()
  departmentId?: string;

  @IsString()
  @IsOptional()
  designationId?: string;

  @IsString()
  @IsOptional()
  branchId?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString()
  @IsOptional()
  reportingManagerId?: string;

  @IsDateString()
  @IsOptional()
  joiningDate?: string;

  @IsString()
  @IsOptional()
  employmentType?: string;

  @IsString()
  @IsOptional()
  gender?: string;

  @IsString()
  @IsOptional()
  maritalStatus?: string;

  @IsString()
  @IsOptional()
  nationality?: string;

  @IsString()
  @IsOptional()
  bloodGroup?: string;

  @IsDateString()
  @IsOptional()
  dateOfBirth?: string;

  @IsString()
  @IsOptional()
  photograph?: string;

  @IsString()
  @IsOptional()
  alternateMobile?: string;

  @IsEmail()
  @IsOptional()
  alternateEmail?: string;

  @IsString()
  @IsOptional()
  emergencyContactName?: string;

  @IsString()
  @IsOptional()
  emergencyContactNumber?: string;

  @IsString()
  @IsOptional()
  employmentStatus?: string;

  @IsDateString()
  @IsOptional()
  confirmationDate?: string;

  @IsString()
  @IsOptional()
  workLocation?: string;

  // Whether this employee does field work and is subject to background location
  // tracking. Optional on create: when omitted it is derived from the role
  // (office roles → false, else true); when provided it overrides that.
  @IsBoolean()
  @IsOptional()
  isFieldStaff?: boolean;

  @IsString()
  @IsOptional()
  userId?: string;

  // When provided, a login User account is provisioned for this employee with
  // the given role and a generated temporary password (returned once).
  @IsString()
  @IsOptional()
  roleId?: string;
}

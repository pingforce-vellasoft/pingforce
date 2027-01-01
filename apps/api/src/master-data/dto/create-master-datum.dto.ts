import { IsString, IsNotEmpty, IsOptional, IsBoolean } from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

export class CreateMasterDataDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  code!: string;

  // Optional fields for LeaveType
  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isPaid?: boolean;
}

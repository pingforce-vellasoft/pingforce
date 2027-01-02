import { IsString, IsNotEmpty, IsDateString } from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

export class ManualCheckoutDto {
  @IsString()
  @IsNotEmpty()
  attendanceSessionId!: string;

  @IsDateString()
  @IsNotEmpty()
  checkoutTime!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  reason!: string;
}

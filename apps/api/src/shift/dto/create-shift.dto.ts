import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CreateShiftDto {
  @Trim()
  @IsNotEmpty()
  @IsString()
  name!: string;

  @Trim()
  @IsNotEmpty()
  @IsString()
  code!: string;

  @Matches(TIME_OF_DAY, { message: 'startTime must be a time like 09:00' })
  startTime!: string; // e.g., "09:00"

  @Matches(TIME_OF_DAY, { message: 'endTime must be a time like 18:00' })
  endTime!: string; // e.g., "18:00"

  @IsOptional()
  @IsNumber()
  @Min(0)
  gracePeriod?: number;
}

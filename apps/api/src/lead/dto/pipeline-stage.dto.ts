import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

export class CreatePipelineStageDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  readonly name!: string;
}

export class RenamePipelineStageDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  readonly name!: string;
}

/** Every stage of the tenant, in the new board order. */
export class ReorderPipelineStagesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  readonly stageIds!: string[];
}

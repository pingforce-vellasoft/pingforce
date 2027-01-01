import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateMasterDataDto } from '../master-data/dto/create-master-datum.dto';
import { CreateShiftDto } from './dto/create-shift.dto';

const wrong = (dto: new () => object, body: object): string[] =>
  validateSync(plainToInstance(dto, body)).map((e) => e.property);

describe('shift and master data input', () => {
  it('accepts a normal shift', () => {
    expect(
      wrong(CreateShiftDto, {
        name: 'Day',
        code: 'DAY',
        startTime: '09:00',
        endTime: '18:00',
      }),
    ).toEqual([]);
  });

  it('refuses impossible times and blank names', () => {
    expect(
      wrong(CreateShiftDto, {
        name: ' ',
        code: 'DAY',
        startTime: '25:99',
        endTime: 'x',
      }),
    ).toEqual(['name', 'startTime', 'endTime']);
    expect(wrong(CreateMasterDataDto, { name: '  ', code: ' ' })).toEqual([
      'name',
      'code',
    ]);
  });
});

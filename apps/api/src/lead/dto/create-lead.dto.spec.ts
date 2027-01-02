import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateLeadDto } from './create-lead.dto';

describe('CreateLeadDto', () => {
  const check = (firstName: string) => {
    const dto = plainToInstance(CreateLeadDto, {
      leadNumber: 'L-1',
      firstName,
    });
    return validate(dto).then((errors) => ({ dto, errors }));
  };

  it('refuses a blank name', async () => {
    const { errors } = await check('   ');
    expect(errors.map((e) => e.property)).toEqual(['firstName']);
  });

  it('removes spaces around a name', async () => {
    const { dto, errors } = await check(' Asha ');
    expect(errors).toHaveLength(0);
    expect(dto.firstName).toBe('Asha');
  });
});

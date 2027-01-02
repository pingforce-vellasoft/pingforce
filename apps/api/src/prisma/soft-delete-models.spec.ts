import { readFileSync } from 'fs';
import { join } from 'path';
import { softDeleteModels } from './soft-delete-models';

describe('softDeleteModels', () => {
  const schema = readFileSync(
    join(__dirname, '../../../../prisma/schema.prisma'),
    'utf8',
  );

  it.each(softDeleteModels)('%s has a deletedAt column', (model) => {
    const body = new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, 'm').exec(
      schema,
    )?.[1];
    expect(body).toMatch(/^\s*deletedAt\s/m);
  });
});

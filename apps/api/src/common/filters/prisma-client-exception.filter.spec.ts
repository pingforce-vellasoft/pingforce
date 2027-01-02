import { ArgumentsHost, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaClientExceptionFilter } from './prisma-client-exception.filter';

describe('PrismaClientExceptionFilter', () => {
  const run = (message: string): { status: jest.Mock; json: jest.Mock } => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({
          status,
          setHeader: jest.fn(),
          getHeader: jest.fn(),
        }),
        getRequest: () => ({ url: '/x', headers: {} }),
      }),
    } as unknown as ArgumentsHost;
    new PrismaClientExceptionFilter().catch(
      new Prisma.PrismaClientValidationError(message, { clientVersion: 'x' }),
      host,
    );
    return { status, json };
  };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  it('answers 400 for a null in a required field', () => {
    const { status, json } = run('Argument `name` must not be null.');
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'name cannot be empty' }),
    );
  });

  it('keeps other validation errors a plain 500', () => {
    const { status, json } = run('Unknown argument `secret`.');
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Internal server error' }),
    );
  });
});

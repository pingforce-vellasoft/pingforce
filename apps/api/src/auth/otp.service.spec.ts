import { createHash } from 'node:crypto';
import { OtpService } from './otp.service';

const CODE = '123456';

function makeService(failedAttempts: number) {
  const prisma = {
    otpCode: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'o1',
        otp: createHash('sha256').update(CODE).digest('hex'),
        failedAttempts,
      }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new OtpService(
    prisma as unknown as ConstructorParameters<typeof OtpService>[0],
    audit as unknown as ConstructorParameters<typeof OtpService>[1],
  );
  return { service, prisma };
}

/** OTP.md §8: five wrong tries use a code up, even for the right answer. */
describe('OtpService.verify attempt limit', () => {
  const verify = (service: OtpService, code: string) =>
    service.verify('t1', 'u1', 'PASSWORD_RESET', code);

  it('accepts the right code after four wrong tries', async () => {
    const { service, prisma } = makeService(4);
    await expect(verify(service, CODE)).resolves.toBeUndefined();
    expect(prisma.otpCode.updateMany).toHaveBeenCalledTimes(1);
  });

  it('counts a wrong code', async () => {
    const { service, prisma } = makeService(0);
    await expect(verify(service, '000000')).rejects.toThrow('OTP-001');
    expect(prisma.otpCode.update).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { failedAttempts: { increment: 1 } },
    });
  });

  it('refuses the right code after five wrong tries', async () => {
    const { service, prisma } = makeService(5);
    await expect(verify(service, CODE)).rejects.toThrow('OTP-004');
    expect(prisma.otpCode.updateMany).not.toHaveBeenCalled();
  });
});

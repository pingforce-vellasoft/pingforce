import { UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AuthService } from './auth.service';

/** Google sign-in stays closed until our own client id is configured. */
describe('AuthService.googleAuth', () => {
  const saved = process.env.GOOGLE_CLIENT_ID;
  const dto = { idToken: 'token', tenantCode: 'T1' };
  const service: AuthService = Object.create(AuthService.prototype);
  let verify: jest.SpyInstance;

  beforeEach(() => {
    verify = jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockImplementation(() => Promise.reject(new Error('bad token')));
  });

  afterEach(() => {
    verify.mockRestore();
    if (saved === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = saved;
  });

  it.each([undefined, '', '  '])(
    'refuses every token when the client id is %p',
    async (clientId) => {
      if (clientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = clientId;
      await expect(service.googleAuth(dto)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it('checks the token was issued to our client id', async () => {
    process.env.GOOGLE_CLIENT_ID = 'ours.apps.googleusercontent.com';
    await expect(service.googleAuth(dto)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(verify).toHaveBeenCalledWith({
      idToken: 'token',
      audience: 'ours.apps.googleusercontent.com',
    });
  });
});

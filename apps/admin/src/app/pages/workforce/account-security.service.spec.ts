import '@angular/compiler';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { describe, it, expect, vi } from 'vitest';
import {
  AccountSecurityService,
  AccountSession,
  deviceLabel,
} from './account-security.service';

const BASE = '/api/v1/security/users/u1';
const phone: AccountSession = {
  id: 's1',
  platform: 'MOBILE',
  userAgent: 'Dart/3.13 (dart:io)',
  lastActivityAt: '2026-12-26T15:00:00Z',
};

function setup() {
  let locked = true;
  const http = {
    get: vi.fn((url: string) =>
      of(url.endsWith('/status') ? { locked, lockedUntil: null } : [phone]),
    ),
    post: vi.fn((url: string) => {
      if (url.endsWith('/unlock')) locked = false;
      return of({ message: 'ok' });
    }),
  };
  const injector = createEnvironmentInjector(
    [{ provide: HttpClient, useValue: http }],
    null as unknown as EnvironmentInjector,
  );
  const service = runInInjectionContext(
    injector,
    () => new AccountSecurityService(),
  );
  return { http, service };
}

const failure = (status: number, message?: string) =>
  throwError(() => new HttpErrorResponse({ status, error: { message } }));

describe('AccountSecurityService', () => {
  it('P2-AUTH-13 unlocks the user and shows the new state', () => {
    const { service, http } = setup();
    service.load('u1');
    expect(service.status()?.locked).toBe(true);
    service.unlock();
    expect(http.post).toHaveBeenCalledWith(`${BASE}/unlock`, {});
    expect(service.status()?.locked).toBe(false);
    expect(service.message()).toBe('Unlocked. They can sign in now.');
    expect(service.busy()).toBe(false);
  });

  it('P2-AUTH-16 signs out one device or all of them', () => {
    const { service, http } = setup();
    service.load('u1');
    service.signOut('s1');
    expect(http.post).toHaveBeenCalledWith(`${BASE}/sessions/s1/revoke`, {});
    service.signOutEverywhere();
    expect(http.post).toHaveBeenCalledWith(`${BASE}/sessions/revoke-all`, {});
  });

  it('stays hidden without an error when users may not be managed', () => {
    const { service, http } = setup();
    http.get.mockReturnValue(failure(403) as never);
    service.load('u1');
    expect(service.status()).toBeNull();
    expect(service.error()).toBe('');
  });

  it('says why an unlock failed and keeps the lock on screen', () => {
    const { service, http } = setup();
    service.load('u1');
    http.post.mockReturnValue(failure(404, 'User not found') as never);
    service.unlock();
    expect(service.error()).toBe('User not found');
    expect(service.message()).toBe('');
    expect(service.status()?.locked).toBe(true);
  });

  it('names devices as the phone app does', () => {
    const web = (userAgent: string | null) =>
      deviceLabel({ ...phone, platform: 'WEB', userAgent });
    expect(deviceLabel(phone)).toBe('PingForce mobile app');
    expect(web('Mozilla/5.0 (Windows NT 10.0) Chrome/159 Safari/537')).toBe(
      'Chrome on Windows',
    );
    expect(web('Mozilla/5.0 (Windows NT 10.0) Chrome/159 Edg/159')).toBe(
      'Edge on Windows',
    );
    expect(web(null)).toBe('Unknown device');
  });
});

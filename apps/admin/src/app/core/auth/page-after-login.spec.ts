import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
} from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('page after sign-in', () => {
  const open = (url: string) =>
    TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: {} },
        { provide: Router, useValue: { parseUrl: vi.fn((url) => url) } },
      ],
    });
  });

  it('returns to the page opened while signed out, once', () => {
    const auth = TestBed.inject(AuthService);
    expect(open('/dashboard/workforce/leaves')).toBe('/login');
    expect(auth.pageAfterLogin(false)).toBe('/dashboard/workforce/leaves');
    expect(auth.pageAfterLogin(false)).toBe('/dashboard');
  });

  it('keeps a platform admin on platform pages', () => {
    const auth = TestBed.inject(AuthService);
    open('/dashboard/workforce/leaves');
    expect(auth.pageAfterLogin(true)).toBe('/dashboard/platform/tenants');
    open('/dashboard/platform/health');
    expect(auth.pageAfterLogin(true)).toBe('/dashboard/platform/health');
  });
});

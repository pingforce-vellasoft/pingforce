import { signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { IdleService } from './idle.service';

const MINUTE = 60_000;

describe('IdleService', () => {
  const isAuthenticated = signal(true);
  const endIdleSession = vi.fn(() => isAuthenticated.set(false));
  const get = vi.fn(() => of({}));

  function start(): IdleService {
    const service = TestBed.inject(IdleService);
    service.start();
    return service;
  }
  const use = () => document.dispatchEvent(new Event('keydown'));

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    isAuthenticated.set(true);
    endIdleSession.mockClear();
    get.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { isAuthenticated, endIdleSession } },
        { provide: HttpClient, useValue: { get } },
      ],
    });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('warns after 29 minutes and signs out after 30', () => {
    const service = start();
    vi.advanceTimersByTime(28 * MINUTE);
    expect(service.warning()).toBe(false);
    vi.advanceTimersByTime(MINUTE);
    expect(service.warning()).toBe(true);
    expect(endIdleSession).not.toHaveBeenCalled();
    vi.advanceTimersByTime(MINUTE);
    expect(endIdleSession).toHaveBeenCalledTimes(1);
    expect(service.warning()).toBe(false);
  });

  it('starts counting again when the portal is used', () => {
    const service = start();
    vi.advanceTimersByTime(29.5 * MINUTE);
    use();
    expect(service.warning()).toBe(false);
    vi.advanceTimersByTime(28 * MINUTE);
    expect(endIdleSession).not.toHaveBeenCalled();
  });

  it('counts use in another tab', () => {
    start();
    vi.advanceTimersByTime(29 * MINUTE);
    localStorage.setItem('pingforce_last_activity', String(Date.now()));
    vi.advanceTimersByTime(5 * MINUTE);
    expect(endIdleSession).not.toHaveBeenCalled();
  });

  it('signs out on wake: the first mouse move does not count', () => {
    start();
    vi.setSystemTime(Date.now() + 120 * MINUTE);
    use();
    expect(endIdleSession).toHaveBeenCalledTimes(1);
  });

  it('refuses an old sign-in when the browser is reopened', () => {
    localStorage.setItem(
      'pingforce_last_activity',
      String(Date.now() - 31 * MINUTE),
    );
    start();
    expect(endIdleSession).toHaveBeenCalledWith({ navigate: false });
  });

  it('tells the API while somebody works, not while idle', () => {
    start();
    vi.advanceTimersByTime(6 * MINUTE);
    expect(get).not.toHaveBeenCalled();
    use();
    expect(get).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MINUTE);
    use();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does nothing on the login page', () => {
    isAuthenticated.set(false);
    const service = start();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(service.warning()).toBe(false);
    expect(endIdleSession).not.toHaveBeenCalled();
  });
});

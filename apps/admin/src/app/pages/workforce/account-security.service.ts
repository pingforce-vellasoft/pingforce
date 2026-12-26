import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { finalize, forkJoin } from 'rxjs';

export interface AccountStatus {
  locked: boolean;
  lockedUntil: string | null;
}

export interface AccountSession {
  id: string;
  platform: string | null;
  userAgent: string | null;
  lastActivityAt: string;
}

/** Lock state and signed-in devices of one user, for administrators. */
@Injectable()
export class AccountSecurityService {
  private readonly http = inject(HttpClient);
  private userId = '';

  /** Null until loaded, and when this administrator may not see it. */
  readonly status = signal<AccountStatus | null>(null);
  readonly sessions = signal<AccountSession[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');

  load(userId: string): void {
    this.userId = userId;
    this.status.set(null);
    this.sessions.set([]);
    this.error.set('');
    this.message.set('');
    this.refresh();
  }

  unlock(): void {
    this.act('unlock', 'Unlocked. They can sign in now.');
  }

  signOut(sessionId: string): void {
    // The API lets a running access token finish its 15 minutes.
    this.act(
      `sessions/${sessionId}/revoke`,
      'Signed out. That device can keep working for up to 15 minutes.',
    );
  }

  signOutEverywhere(): void {
    this.act('sessions/revoke-all', 'Signed out on every device.');
  }

  private act(path: string, done: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    this.http
      .post(`${this.base()}/${path}`, {})
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.message.set(done);
          this.refresh();
        },
        error: (error: HttpErrorResponse) => this.fail(error),
      });
  }

  private refresh(): void {
    const userId = this.userId;
    forkJoin({
      status: this.http.get<AccountStatus>(`${this.base()}/status`),
      sessions: this.http.get<AccountSession[]>(`${this.base()}/sessions`),
    }).subscribe({
      next: ({ status, sessions }) => {
        if (userId !== this.userId) return; // another employee was opened
        this.status.set(status);
        this.sessions.set(sessions);
      },
      error: (error: HttpErrorResponse) => {
        // No permission to manage users: the panel stays hidden.
        if (error.status !== 403) this.fail(error);
      },
    });
  }

  private fail(error: HttpErrorResponse): void {
    const message = error.error?.message;
    this.error.set(
      typeof message === 'string' && message
        ? message
        : error.status === 0
          ? 'The server could not be reached.'
          : 'Something went wrong. Please try again.',
    );
  }

  private base(): string {
    return `/api/v1/security/users/${this.userId}`;
  }
}

const BROWSERS: readonly (readonly [string, string])[] = [
  // Order matters: Edge and Opera also say Chrome, and Chrome says Safari.
  ['Edg', 'Edge'],
  ['OPR/', 'Opera'],
  ['Firefox/', 'Firefox'],
  ['FxiOS/', 'Firefox'],
  ['Chrome/', 'Chrome'],
  ['CriOS/', 'Chrome'],
  ['Safari/', 'Safari'],
];
const SYSTEMS: readonly (readonly [string, string])[] = [
  ['Windows', 'Windows'],
  ['Android', 'Android'],
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Mac OS X', 'Mac'],
  ['Linux', 'Linux'],
];

/** Same names as the phone app's Active Sessions screen. */
export function deviceLabel(session: AccountSession): string {
  const agent = session.userAgent ?? '';
  if (agent.startsWith('Dart/') || session.platform === 'MOBILE')
    return 'PingForce mobile app';
  const name = (list: typeof BROWSERS) =>
    list.find(([key]) => agent.includes(key))?.[1];
  const browser = name(BROWSERS);
  const system = name(SYSTEMS);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}

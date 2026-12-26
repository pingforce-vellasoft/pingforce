import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';

const LAST_ACTIVITY_KEY = 'pingforce_last_activity';
const MINUTE_MS = 60_000;
const IDLE_LIMIT_MS = 30 * MINUTE_MS;
const WARNING_MS = MINUTE_MS;
/** How often a person at work tells the API so, even without other requests. */
const KEEP_ALIVE_MS = 5 * MINUTE_MS;

/**
 * Signs the portal out after 30 minutes without mouse, touch or keyboard use
 * (SessionManagement.md §8). Requests do not count: pages that poll would keep
 * an unattended screen signed in.
 *
 * The time of last use is shared by all tabs, so work in one keeps the others
 * open. Each tab only clears itself. Telling the API could make two tabs
 * present the same refresh token, which it treats as theft and answers by
 * ending every session. It refuses an idle portal session by itself.
 */
@Injectable({ providedIn: 'root' })
export class IdleService {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  /** True during the last minute before signing out. */
  readonly warning = signal(false);

  private lastKeepAlive = Date.now();

  /** Call before the stored sign-in is used: it may be too old. */
  start(): void {
    if (this.isExpired()) this.auth.endIdleSession({ navigate: false });
    const listening = new AbortController();
    for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel'])
      document.addEventListener(event, () => this.onActivity(), {
        capture: true,
        passive: true,
        signal: listening.signal,
      });
    const timer = setInterval(() => this.check(), 1000);
    this.destroyRef.onDestroy(() => {
      listening.abort();
      clearInterval(timer);
    });
  }

  private onActivity(): void {
    // First, or the mouse move that wakes a sleeping computer would count.
    if (this.check()) return;
    const now = Date.now();
    if (now - this.lastActivity() < 1000) return;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    this.warning.set(false);
    if (
      this.auth.isAuthenticated() &&
      now - this.lastKeepAlive >= KEEP_ALIVE_MS
    ) {
      this.lastKeepAlive = now;
      this.http.get('/api/v1/auth/me').subscribe({ error: () => undefined });
    }
  }

  /** Returns true when it signed the portal out. */
  private check(): boolean {
    if (this.isExpired()) {
      this.warning.set(false);
      this.auth.endIdleSession();
      return true;
    }
    this.warning.set(
      this.auth.isAuthenticated() &&
        Date.now() - this.lastActivity() >= IDLE_LIMIT_MS - WARNING_MS,
    );
    return false;
  }

  private isExpired(): boolean {
    return (
      this.auth.isAuthenticated() &&
      Date.now() - this.lastActivity() >= IDLE_LIMIT_MS
    );
  }

  private lastActivity(): number {
    const stored = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
    if (stored) return stored;
    // Signed in before this was tracked: start counting now.
    const now = Date.now();
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    return now;
  }
}

import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

/** One row of GET /notifications/feed (always the signed-in user's own). */
export interface FeedNotification {
  readonly id: string;
  readonly category: string;
  readonly title: string;
  readonly body: string | null;
  readonly deepLinkRoute: string | null;
  readonly isRead: boolean;
  readonly createdAt: string;
}

/** The feed stores phone routes; these are the same places in the portal. */
export function portalRoute(deepLink: string | null): string | null {
  if (!deepLink) return null;
  const fault = /^\/faults\/([\w-]+)$/.exec(deepLink);
  if (fault) return `/dashboard/crm/faults/${fault[1]}`;
  if (deepLink.startsWith('/visits/')) return '/dashboard/workforce/visits';
  if (deepLink === '/leave') return '/dashboard/workforce/leaves';
  return null;
}

@Injectable({ providedIn: 'root' })
export class NotificationFeedService {
  private readonly http = inject(HttpClient);
  private readonly api = '/api/v1/notifications/feed';

  readonly items = signal<readonly FeedNotification[]>([]);
  readonly unread = signal(0);
  readonly failed = signal(false);

  load(): void {
    this.failed.set(false);
    this.http
      .get<FeedNotification[]>(this.api, { params: { take: 10 } })
      .subscribe({
        next: (items) => this.items.set(items),
        error: () => {
          this.items.set([]);
          this.failed.set(true);
        },
      });
    this.http.get<{ count: number }>(`${this.api}/unread-count`).subscribe({
      next: ({ count }) => this.unread.set(count),
      error: () => this.unread.set(0),
    });
  }

  markRead(item: FeedNotification): void {
    if (item.isRead) return;
    this.http.post(`${this.api}/${item.id}/read`, {}).subscribe({
      next: () => {
        this.items.update((list) =>
          list.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
        );
        this.unread.update((n) => Math.max(0, n - 1));
      },
      // The row simply stays unread; opening it must not be blocked by this.
      error: () => undefined,
    });
  }

  markAllRead(): void {
    this.http.post(`${this.api}/read-all`, {}).subscribe({
      next: () => {
        this.items.update((list) => list.map((n) => ({ ...n, isRead: true })));
        this.unread.set(0);
      },
      error: () => this.failed.set(true),
    });
  }
}

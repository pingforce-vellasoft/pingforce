import { Component, effect, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ConfirmDialogComponent } from '../../core/components/confirm-dialog.component';
import {
  AccountSecurityService,
  deviceLabel,
} from './account-security.service';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-account-security',
  standalone: true,
  imports: [DatePipe, MatButtonModule, MatDialogModule, MatIconModule],
  providers: [AccountSecurityService],
  template: `
    @if (account.error()) {
      <p class="note error" role="alert">{{ account.error() }}</p>
    }
    @if (account.status(); as status) {
      <section class="panel" aria-labelledby="account-security-title">
        <h3 id="account-security-title">
          <mat-icon>lock_person</mat-icon> Sign-in and devices
        </h3>
        @if (account.message()) {
          <p class="note ok" role="status">{{ account.message() }}</p>
        }

        <div class="row">
          @if (status.locked) {
            <div>
              <strong class="locked">Locked</strong>
              <span class="detail"
                >Too many wrong passwords. Unlocks by itself at
                {{ status.lockedUntil | date: 'shortTime' }}.</span
              >
            </div>
            @if (auth.can('USERS:UPDATE')) {
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="account.busy()"
                (click)="account.unlock()"
              >
                Unlock
              </button>
            }
          } @else {
            <div>
              <strong>Not locked</strong>
              <span class="detail">This person can sign in.</span>
            </div>
          }
        </div>

        @for (session of account.sessions(); track session.id) {
          <div class="row">
            <div>
              <strong>{{ label(session) }}</strong>
              <span class="detail"
                >Last used
                {{ session.lastActivityAt | date: 'd MMM, h:mm a' }}</span
              >
            </div>
            @if (auth.can('USERS:UPDATE')) {
              <button
                mat-stroked-button
                type="button"
                [attr.aria-label]="'Sign out ' + label(session)"
                [disabled]="account.busy()"
                (click)="account.signOut(session.id)"
              >
                Sign out
              </button>
            }
          </div>
        } @empty {
          <p class="detail">Not signed in on any device.</p>
        }

        @if (account.sessions().length > 0) {
          @if (auth.can('USERS:UPDATE')) {
            <button
              mat-stroked-button
              type="button"
              class="everywhere"
              [disabled]="account.busy()"
              (click)="signOutEverywhere()"
            >
              Sign out everywhere
            </button>
          }
        }
      </section>
    }
  `,
  styles: [
    `
      .panel {
        margin-top: 24px;
        padding: 32px;
        border-radius: 24px;
        border: 1px solid rgba(255, 255, 255, 0.05);
        background: rgba(30, 41, 59, 0.7);
        color: #f8fafc;
      }
      h3 {
        display: flex;
        align-items: center;
        gap: 12px;
        margin: 0 0 16px;
        font-size: 18px;
      }
      h3 mat-icon {
        color: #8b5cf6;
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 12px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      }
      .row button {
        flex-shrink: 0;
      }
      .detail {
        display: block;
        margin-top: 4px;
        font-size: 13px;
        color: #94a3b8;
      }
      .locked {
        color: #fca5a5;
      }
      .everywhere {
        margin-top: 16px;
      }
      .note {
        padding: 12px 16px;
        border-radius: 12px;
        margin: 16px 0;
      }
      .note.error {
        background: rgba(239, 68, 68, 0.12);
        color: #fca5a5;
      }
      .note.ok {
        background: rgba(34, 197, 94, 0.12);
        color: #86efac;
      }
    `,
  ],
})
export class AccountSecurityComponent {
  readonly auth = inject(AuthService);
  readonly userId = input.required<string>();
  readonly name = input.required<string>();

  protected readonly account = inject(AccountSecurityService);
  protected readonly label = deviceLabel;
  private readonly dialog = inject(MatDialog);

  constructor() {
    effect(() => this.account.load(this.userId()));
  }

  protected signOutEverywhere(): void {
    this.dialog
      .open(ConfirmDialogComponent, {
        width: '450px',
        panelClass: 'premium-dialog',
        data: {
          title: 'Sign out everywhere',
          message: 'Sign out ',
          emphasis: this.name(),
          messageSuffix: ' on every device?',
          subMessage: 'They can sign in again with their password.',
          confirmText: 'Sign out everywhere',
          icon: 'logout',
        },
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) this.account.signOutEverywhere();
      });
  }
}

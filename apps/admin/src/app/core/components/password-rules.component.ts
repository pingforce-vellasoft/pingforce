import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PASSWORD_RULES } from '../password-rules';

/** The password rules, each ticked off while the user types. */
@Component({
  selector: 'app-password-rules',
  standalone: true,
  imports: [MatIconModule],
  template: `
    <p class="title">Your password needs:</p>
    <ul>
      @for (rule of rules(); track rule.text) {
        <li [class.met]="rule.met">
          <mat-icon aria-hidden="true">{{
            rule.met ? 'check_circle' : 'radio_button_unchecked'
          }}</mat-icon>
          <span>{{ rule.text }}</span>
          @if (rule.met) {
            <span class="visually-hidden">(done)</span>
          }
        </li>
      }
    </ul>
  `,
  styles: [
    `
      :host {
        display: block;
        margin: 4px 0 16px;
        font-size: 13px;
        color: #cbd5e1;
      }
      .title {
        margin: 0 0 4px;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        display: flex;
        align-items: center;
        gap: 8px;
        line-height: 22px;
      }
      mat-icon {
        width: 16px;
        height: 16px;
        font-size: 16px;
      }
      .met {
        color: #4ade80;
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
    `,
  ],
})
export class PasswordRulesComponent {
  readonly password = input<string | null | undefined>('');

  protected readonly rules = computed(() =>
    PASSWORD_RULES.map((rule) => ({
      text: rule.text,
      met: rule.test(this.password() ?? ''),
    })),
  );
}

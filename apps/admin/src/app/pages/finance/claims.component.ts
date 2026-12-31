import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatTableModule } from '@angular/material/table';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import {
  FinanceService,
  ExpenseClaim,
  apiErrorText,
} from '../../core/services/finance.service';
import { ConfirmDialogComponent } from '../../core/components/confirm-dialog.component';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-claims',
  standalone: true,
  imports: [
    CommonModule,
    MatTableModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatSnackBarModule,
    MatDialogModule,
  ],
  template: `
    <div class="header-container">
      <h1>Expense Claims</h1>
      <p>Review and process employee reimbursement requests</p>
    </div>

    <mat-card class="table-container">
      <table mat-table [dataSource]="dataSource">
        <ng-container matColumnDef="employee">
          <th mat-header-cell *matHeaderCellDef>Employee</th>
          <td mat-cell *matCellDef="let element">
            {{ element.employee.firstName }} {{ element.employee.lastName }}
          </td>
        </ng-container>

        <ng-container matColumnDef="type">
          <th mat-header-cell *matHeaderCellDef>Type</th>
          <td mat-cell *matCellDef="let element">
            {{ element.expenseCategory.name }}
          </td>
        </ng-container>

        <ng-container matColumnDef="amount">
          <th mat-header-cell *matHeaderCellDef>Amount</th>
          <td mat-cell *matCellDef="let element">
            {{ element.amount | number: '1.2-2' }}
          </td>
        </ng-container>

        <ng-container matColumnDef="date">
          <th mat-header-cell *matHeaderCellDef>Date</th>
          <td mat-cell *matCellDef="let element">
            {{ element.date | date: 'mediumDate' }}
          </td>
        </ng-container>

        <ng-container matColumnDef="actions">
          <th mat-header-cell *matHeaderCellDef class="action-cell">Actions</th>
          <td mat-cell *matCellDef="let element" class="action-cell">
            @if (element.receiptUrl) {
              <a
                mat-icon-button
                color="accent"
                [href]="element.receiptUrl"
                target="_blank"
                matTooltip="View Receipt"
              >
                <mat-icon>receipt</mat-icon>
              </a>
            }
            @if (auth.can('CLAIMS:APPROVE')) {
              <button
                mat-flat-button
                color="primary"
                class="action-btn"
                (click)="process(element.id, 'APPROVED')"
              >
                <mat-icon>check</mat-icon> Approve
              </button>
            }
            @if (auth.can('CLAIMS:APPROVE')) {
              <button
                mat-stroked-button
                color="warn"
                class="action-btn"
                (click)="process(element.id, 'REJECTED')"
              >
                <mat-icon>close</mat-icon> Reject
              </button>
            }
          </td>
        </ng-container>

        <tr mat-header-row *matHeaderRowDef="displayedColumns"></tr>
        <tr mat-row *matRowDef="let row; columns: displayedColumns"></tr>
      </table>

      @if (dataSource.length === 0) {
        <div class="empty-state">No pending expense claims!</div>
      }
    </mat-card>
  `,
  styles: [
    `
      :host {
        display: block;
        padding: 24px;
      }
      .header-container {
        margin-bottom: 24px;
      }
      .header-container h1 {
        margin: 0;
        font-size: 24px;
        font-weight: 500;
      }
      .header-container p {
        margin: 4px 0 0 0;
        color: #666;
      }
      .table-container {
        overflow: hidden;
        padding: 0;
      }
      table {
        width: 100%;
      }
      .action-cell {
        width: 280px;
        text-align: right;
      }
      .action-btn {
        margin-left: 8px;
      }
      .empty-state {
        padding: 48px;
        text-align: center;
        color: #757575;
        font-size: 16px;
      }
    `,
  ],
})
export class ClaimsComponent implements OnInit {
  readonly auth = inject(AuthService);
  private financeService = inject(FinanceService);
  private snackBar = inject(MatSnackBar);
  private dialog = inject(MatDialog);

  displayedColumns: string[] = [
    'employee',
    'type',
    'amount',
    'date',
    'actions',
  ];
  dataSource: ExpenseClaim[] = [];

  ngOnInit() {
    this.loadData();
  }

  loadData() {
    this.financeService.getPendingClaims().subscribe({
      next: (data) => {
        this.dataSource = data;
      },
      error: (err) => console.error('Failed to load pending claims', err),
    });
  }

  process(id: string, status: string) {
    const isReject = status.toLowerCase() === 'rejected';
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '450px',
      panelClass: 'premium-dialog',
      data: {
        title: `${status.charAt(0).toUpperCase() + status.slice(1).toLowerCase()} Claim`,
        message: `Are you sure you want to ${status.toLowerCase()} this claim?`,
        confirmText: `Yes, ${status.toLowerCase()}`,
        color: isReject ? 'warn' : 'primary',
        icon: isReject ? 'cancel' : 'check_circle',
      },
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result) {
        this.financeService.processClaim(id, status).subscribe({
          next: (claim) => {
            this.snackBar.open(
              // A claim with more approval stages stays pending after this one.
              claim.status === 'PENDING'
                ? 'Approval recorded. The claim waits for the next approver.'
                : `Claim ${status.toLowerCase()}.`,
              'Close',
              { duration: 4000 },
            );
            this.loadData();
          },
          error: (err) => {
            this.snackBar.open(
              apiErrorText(err, 'The claim was not changed. Try again.'),
              'Close',
              { duration: 6000 },
            );
            this.loadData();
          },
        });
      }
    });
  }
}

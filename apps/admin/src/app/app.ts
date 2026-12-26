import { Component, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { IdleService } from './core/auth/idle.service';
import { LoadingService } from './core/services/loading.service';

@Component({
  imports: [RouterModule, MatProgressBarModule],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected title = 'admin';
  loadingService = inject(LoadingService);
  idle = inject(IdleService);
}

import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TranslationService } from './core/services/translation.service';
import { ConnectivityService } from './core/services/connectivity.service';
import { VersionCheckService } from './core/services/version-check.service';
import { InstallBannerComponent } from './shared/components/install-banner/install-banner.component';
import { TranslatePipe } from './shared/pipes/translate.pipe';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, TranslatePipe, InstallBannerComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly versionCheck = inject(VersionCheckService);
  protected readonly connectivity = inject(ConnectivityService);

  constructor() {
    inject(TranslationService).init();
  }
}

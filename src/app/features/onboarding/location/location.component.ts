import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { APP_BRAND } from '../../../shared/constants/app-brand';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-onboarding-location',
  imports: [TranslatePipe, AppIconComponent],
  template: `
    <div class="location-page">
      <header class="location-header">
        <img [src]="brand.logoPath" [alt]="brand.name" class="location-logo" />
      </header>
      <main class="location-content">
        <section class="card location-panel" aria-labelledby="location-title">
          <h1 id="location-title" class="location-title">{{ 'onboarding.location.title' | translate }}</h1>
          <p class="location-subtitle">
            {{ 'onboarding.location.subtitle' | translate: { brand: brand.name } }}
          </p>
          <div class="location-permission">
            <span class="location-icon"><app-icon name="location" [size]="28" [stroke]="false" /></span>
            <div>
              <h2 class="permission-title">{{ 'onboarding.location.permissionTitle' | translate }}</h2>
              <p class="card-subtitle mt-1">{{ 'onboarding.location.permissionSubtitle' | translate }}</p>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-block mt-2" (click)="grantPermission()">
            {{ 'onboarding.location.grant' | translate }}
          </button>
          <button type="button" class="btn btn-ghost btn-block mt-1" (click)="skip()">
            {{ 'onboarding.location.skip' | translate }}
          </button>

          @if (message(); as msg) {
            <p class="location-feedback">{{ msg | translate }}</p>
          }
        </section>
      </main>
    </div>
  `,
  styleUrl: './location.component.css',
})
export class OnboardingLocationComponent {
  private readonly router = inject(Router);
  private readonly locationService = inject(LocationSettingsService);
  readonly brand = APP_BRAND;
  readonly message = signal('');

  async grantPermission(): Promise<void> {
    this.message.set('');
    const ok = await this.locationService.requestCurrentLocation();
    if (ok.ok) {
      this.message.set('onboarding.location.enabledRedirect');
      setTimeout(() => void this.router.navigate(['/onboarding/notification']), 1000);
    } else {
      this.message.set('onboarding.location.failed');
    }
  }

  skip(): void {
    this.message.set('');
    void this.router.navigate(['/app'], { replaceUrl: true });
  }
}

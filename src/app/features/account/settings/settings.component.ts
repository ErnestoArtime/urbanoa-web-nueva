import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { Component, inject, signal } from '@angular/core';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { LocationSettingsService, type LocationPermissionState } from '../../../core/services/location-settings.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-account-settings',
  imports: [AppIconComponent, TranslatePipe, DetailPanelHeaderComponent],
  template: `
    <div class="page account-static-page settings-page">
      <app-detail-panel-header [title]="'account.settings.title' | translate" backRoute="/app/account" />

      <section class="card settings-card" aria-labelledby="location-settings-title">
        <div class="section-heading">
          <div class="heading-with-icon">
            <app-icon name="myLocation" [size]="21" [stroke]="false" />
            <h3 id="location-settings-title">{{ 'account.settings.location.title' | translate }}</h3>
          </div>
          <span class="security-state" [class.active]="locationService.settings().permissionState === 'granted'">{{
            permissionLabelKey() | translate
          }}</span>
        </div>
        <p class="section-copy">{{ 'account.settings.location.description' | translate }}</p>
        <div class="location-actions">
          @if (locationService.settings().permissionState !== 'granted') {
            <button type="button" class="btn btn-primary btn-sm" (click)="requestLocation()">
              {{ 'account.settings.location.enable' | translate }}
            </button>
          } @else {
            <label class="switch-row"
              ><span>{{ 'account.settings.location.useCurrent' | translate }}</span
              ><input
                type="checkbox"
                [checked]="locationService.settings().useCurrentLocation"
                (change)="locationService.toggleUseCurrentLocation($any($event.target).checked)" /><span class="switch"></span
            ></label>
          }
        </div>
        @if (locationMessage(); as key) {
          <p class="inline-message">{{ key | translate }}</p>
        }
      </section>
    </div>
  `,
  styleUrl: './settings.component.css',
})
export class AccountSettingsComponent {
  readonly locationService = inject(LocationSettingsService);
  readonly locationMessage = signal('');

  permissionLabelKey(): string {
    const map: Record<LocationPermissionState, string> = {
      unknown: 'account.settings.location.statusInactive',
      prompt: 'account.settings.location.statusPrompt',
      granted: 'account.settings.location.statusGranted',
      denied: 'account.settings.location.statusDenied',
      unsupported: 'account.settings.location.statusUnsupported',
    };
    return map[this.locationService.settings().permissionState];
  }
  async requestLocation(): Promise<void> {
    this.locationMessage.set('');
    const result = await this.locationService.requestCurrentLocation();
    this.locationMessage.set(
      result.ok
        ? 'account.settings.location.enabledMessage'
        : result.status === 'denied'
          ? 'account.settings.location.blockedMessage'
          : 'account.settings.location.failedMessage',
    );
  }
}

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PwaInstallService } from '../../../core/services/pwa-install.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-install-banner',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pwaInstall.offer(); as offer) {
      <section class="install-banner" role="dialog" aria-labelledby="install-banner-title">
        <img class="install-banner-icon" src="icons/icon-192x192.png" alt="" width="40" height="40" />
        <div class="install-banner-body">
          <strong id="install-banner-title">{{ 'pwaInstall.title' | translate }}</strong>
          <span>{{ (offer === 'ios' ? 'pwaInstall.iosHint' : 'pwaInstall.description') | translate }}</span>
        </div>
        <div class="install-banner-actions">
          @if (offer === 'prompt') {
            <button type="button" class="install-banner-primary" (click)="pwaInstall.install()">
              {{ 'pwaInstall.install' | translate }}
            </button>
          }
          <button type="button" (click)="pwaInstall.dismiss()">
            {{ (offer === 'ios' ? 'common.close' : 'pwaInstall.later') | translate }}
          </button>
        </div>
      </section>
    }
  `,
  styleUrl: './install-banner.component.css',
})
export class InstallBannerComponent {
  protected readonly pwaInstall = inject(PwaInstallService);
}

import { AppIconComponent } from '../../shared/icons/app-icon.component';
import { Component, inject, input } from '@angular/core';
import { Location } from '@angular/common';
import { TranslationService } from '../../core/services/translation.service';
import { APP_BRAND } from '../../shared/constants/app-brand';
import { Router } from '@angular/router';

@Component({
  imports: [AppIconComponent],
  selector: 'app-header',
  template: `
    <header class="app-header">
      @if (showBack()) {
        <button type="button" class="app-header-back" (click)="goBack()" [attr.aria-label]="backAriaLabel()">
          <app-icon name="arrowBackBlack24" [size]="24" [stroke]="false" />
        </button>
      } @else {
        <span class="app-header-spacer"></span>
      }
      <h1 class="app-header-title">{{ title() }}</h1>
      <div class="app-header-right">
        <ng-content />
      </div>
    </header>
  `,
  styleUrl: './app-header.component.css',
})
export class AppHeaderComponent {
  private readonly translationService = inject(TranslationService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  title = input(APP_BRAND.name);
  showBack = input(true);

  backAriaLabel = () => this.translationService.translate('common.back');

  goBack(): void {
    const current = this.router.url.split('?')[0];
    if (current === '/app/parking/streets') {
      const { origin, city, cityId, cityName, plate, vehicleId } = this.router.parseUrl(this.router.url).queryParams;
      const destination = origin === 'map' ? '/app/parking' : '/app/parking/cities';
      void this.router.navigate([destination], { queryParams: { city, cityId, cityName, plate, vehicleId } });
      return;
    }

    const previousSteps: Record<string, string> = {
      '/app/parking/cities': '/app/parking',
      '/app/parking/city-info': '/app/parking',
      '/app/parking/tickets': '/app/parking',
      '/app/parking/ticket': '/app/parking/tickets',
      '/app/parking/time-steps': '/app/parking/tickets',
      '/app/parking/confirm': '/app/parking/time-steps',
    };
    const previous = previousSteps[current];
    if (previous) {
      const queryParams = this.router.parseUrl(this.router.url).queryParams;
      const destination =
        current === '/app/parking/tickets' && queryParams['selectionOrigin'] === 'streets' ? '/app/parking/streets' : previous;
      void this.router.navigate([destination], { queryParams });
      return;
    }
    this.location.back();
  }
}

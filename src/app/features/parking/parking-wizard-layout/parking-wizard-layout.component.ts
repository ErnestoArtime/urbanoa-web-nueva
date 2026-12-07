import { joinParts } from '../../../shared/utils/join-parts';
import { currentUrlSignal } from '../../../core/utils/current-url';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { Component, computed, inject, OnInit } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ParkingFlowStore } from '../parking-flow.store';
import { VehicleService } from '../../../core/services/vehicle.service';

interface WizardStep {
  labelKey: string;
  hintKey: string;
  path: string;
}

@Component({
  selector: 'app-parking-wizard-layout',
  imports: [RuntimeStyleDirective, RouterLink, RouterOutlet, TranslatePipe],
  template: `
    <div class="parking-wizard" [class.map-screen]="isMapScreen()" [class.purchase-screen]="isPurchaseScreen()">
      <aside class="wizard-sidebar">
        <div class="wizard-heading">
          <span class="wizard-kicker">{{ 'parking.wizard.kicker' | translate }}</span>
          <h1>{{ 'parking.wizard.title' | translate }}</h1>
          <p>{{ 'parking.wizard.subtitle' | translate }}</p>
        </div>

        <ol class="wizard-steps" [attr.aria-label]="'parking.wizard.ariaLabel' | translate">
          @for (step of steps; track step.path; let index = $index) {
            <li [class.active]="index === currentStep()" [class.complete]="index < currentStep()">
              @if (index < currentStep()) {
                <a [routerLink]="step.path" [queryParams]="query()" class="step-link">
                  <span class="step-number">✓</span
                  ><span
                    ><strong>{{ step.labelKey | translate }}</strong
                    ><small>{{ step.hintKey | translate }}</small></span
                  >
                </a>
              } @else {
                <div class="step-link">
                  <span class="step-number">{{ index + 1 }}</span
                  ><span
                    ><strong>{{ step.labelKey | translate }}</strong
                    ><small>{{ step.hintKey | translate }}</small></span
                  >
                </div>
              }
            </li>
          }
        </ol>

        @if (hasAvailableVehicles() && query()['cityName']) {
          <section class="wizard-summary">
            <span>{{ 'parking.wizard.currentSelection' | translate }}</span>
            @if (query()['cityName']) {
              <p>
                <small>{{ 'parking.wizard.municipio' | translate }}</small
                ><strong>{{ query()['cityName'] }}</strong>
              </p>
            }
            @if (query()['zone']) {
              <p>
                <small>{{ 'common.zone' | translate }}</small
                ><strong>{{ joinParts([query()['zone'], query()['sector']]) }}</strong>
              </p>
            }
            @if (query()['street']) {
              <p>
                <small>{{ 'parking.wizard.street' | translate }}</small
                ><strong>{{ query()['street'] }}</strong>
              </p>
            }
            @if (query()['duration']) {
              <p>
                <small>{{ 'parking.wizard.duration' | translate }}</small
                ><strong>{{ query()['duration'] }}</strong>
              </p>
            }
          </section>
        }
      </aside>

      <section class="wizard-detail" [class.map-step]="currentStep() === 0">
        <header class="wizard-mobile-head" [class.map-step]="currentStep() === 0">
          <span>{{ 'parking.wizard.step' | translate: { current: '' + (currentStep() + 1), total: '' + steps.length } }}</span>
          <strong>{{ steps[currentStep()].labelKey | translate }}</strong>
          <div class="mobile-progress"><i [appRuntimeStyle]="{ width: ((currentStep() + 1) / steps.length) * 100 + '%' }"></i></div>
        </header>
        <div class="wizard-route">
          <router-outlet />
        </div>
      </section>
    </div>
  `,
  styleUrl: './parking-wizard-layout.component.css',
})
export class ParkingWizardLayoutComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly store = inject(ParkingFlowStore);
  private readonly vehicleService = inject(VehicleService);
  readonly hasAvailableVehicles = computed(() => this.vehicleService.vehicles().length > 0);
  readonly steps: WizardStep[] = [
    { labelKey: 'parking.wizard.step1.label', hintKey: 'parking.wizard.step1.hint', path: '/app/parking' },
    { labelKey: 'parking.zones', hintKey: 'parking.wizard.step2.hint', path: '/app/parking/tickets' },
    { labelKey: 'parking.wizard.step3.label', hintKey: 'parking.wizard.step3.hint', path: '/app/parking/time-steps' },
    { labelKey: 'parking.wizard.step4.label', hintKey: 'parking.wizard.step4.hint', path: '/app/parking/confirm' },
    { labelKey: 'parking.wizard.step5.label', hintKey: 'parking.wizard.step5.hint', path: '/app/parking/success' },
  ];
  readonly joinParts = joinParts;
  private readonly url = currentUrlSignal(this.router);
  readonly isMapScreen = computed(() => this.url().split(/[?#]/, 1)[0] === '/app/parking');
  readonly isPurchaseScreen = computed(() => {
    const path = this.url().split(/[?#]/, 1)[0];
    return this.steps.slice(1, 4).some((step) => step.path === path);
  });
  readonly query = computed(() => {
    const urlParams = this.router.parseUrl(this.url()).queryParams as Record<string, string>;
    const s = this.store.vm();
    const cityName = s.cityName || urlParams['cityName'] || '';
    return {
      ...urlParams,
      ...(cityName ? { cityName } : {}),
      ...(s.zoneName ? { zone: s.zoneName } : {}),
      ...(s.sectorName ? { sector: s.sectorName } : {}),
      ...(s.street ? { street: s.street } : {}),
      ...(s.streetId ? { streetId: s.streetId } : {}),
      ...(s.plate ? { plate: s.plate } : {}),
      ...(s.duration ? { duration: s.duration } : {}),
      ...(s.vehicleId ? { vehicleId: s.vehicleId } : {}),
    };
  });

  async ngOnInit(): Promise<void> {
    if (this.vehicleService.source() !== 'remote') await this.vehicleService.load();
  }
  private readonly routeSegment = computed(() => this.url().split(/[?#]/)[0].replace(/\/+$/, '').split('/').at(-1));
  readonly currentStep = computed(() => {
    switch (this.routeSegment()) {
      case 'success':
        return 4;
      case 'confirm':
        return 3;
      case 'time-steps':
        return 2;
      case 'tickets':
      case 'ticket':
        return 1;
      default:
        return 0;
    }
  });
}

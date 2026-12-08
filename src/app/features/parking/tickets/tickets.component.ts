import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { normalizeSectorColor } from '../../../shared/utils/sector-color';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingFlowQuery, readParkingFlowQuery } from '../parking-flow.model';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ParkingApiService, ParkingTicketOption } from '../../../core/services/parking-api.service';
import { TranslationService } from '../../../core/services/translation.service';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { joinParts } from '../../../shared/utils/join-parts';

@Component({
  selector: 'app-parking-tickets',
  imports: [
    OpsErrorModalComponent,
    DetailPanelHeaderComponent,
    RuntimeStyleDirective,
    RouterLink,
    LoaderComponent,
    TranslatePipe,
    AppIconComponent,
  ],
  template: `
    <app-loader [visible]="loading()" [message]="'parking.tickets.loading' | translate" />
    <div class="page flow-page">
      <app-detail-panel-header
        [title]="'parking.zones' | translate"
        [backRoute]="backRoute()"
        [backParams]="backParams()"
        [backDesktop]="true"
      />
      <h1 class="page-title">{{ 'parking.zones' | translate }}</h1>
      <div class="tariff-list">
        @for (tariff of tariffs(); track tariff) {
          <article
            class="ticket-option"
            [class.ticket-option-information]="tariff.id === '0'"
            [attr.role]="tariff.id === '0' ? 'status' : null"
          >
            <div
              class="ticket-zone-header"
              [class.ticket-zone-header-unavailable]="isUnavailable(tariff)"
              [appRuntimeStyle]="{
                '--ticket-zone-color': normalizeSectorColor(tariff.sectorColor || query().sectorColor) || 'var(--color-parking-fallback)',
              }"
            >
              @if (joinParts([tariff.zoneName, tariff.sectorName]); as title) {
                <h2>{{ title }}</h2>
              }
            </div>
            <div class="ticket-content">
              @if (tariff.id !== '0') {
                @if (tariff.name) {
                  <p class="ticket-row ticket-name">
                    <app-icon name="ticketSector" [size]="16" /><strong>{{ tariff.name }}</strong>
                  </p>
                }
                @if (tariff.schedule) {
                  <p class="ticket-row">
                    <app-icon name="ticketSchedule" [size]="16" [ariaLabel]="'parking.tickets.schedule' | translate" /><span
                      class="ticket-schedule"
                      >{{ tariff.schedule }}</span
                    >
                  </p>
                }
                @if (tariff.maxTime) {
                  <p class="ticket-row">
                    <app-icon name="ticketMinTime" [size]="16" [ariaLabel]="'parking.tickets.maximumTime' | translate" /><span>{{
                      tariff.maxTime
                    }}</span>
                  </p>
                }
                @if (tariff.minAmount || tariff.price; as price) {
                  <p class="ticket-row">
                    <app-icon name="ticketMinPrice" [size]="16" [ariaLabel]="'parking.tickets.amount' | translate" /><span>{{
                      price
                    }}</span>
                  </p>
                }
              }
              @if (tariff.desc && (tariff.id === '0' || tariff.ticketBehavior === 0 || tariff.ticketBehavior === 3)) {
                <div class="ticket-row ticket-behavior">
                  @if (tariff.id === '0' || tariff.ticketBehavior === 3) {
                    <app-icon name="warning" [size]="18" />
                  }
                  <p>{{ tariff.desc }}</p>
                </div>
              }
              @if (tariff.id !== '0' && tariff.ticketBehavior === 1) {
                <a
                  routerLink="/app/parking/time-steps"
                  [queryParams]="withTariff(tariff)"
                  (click)="onSelectTariff(tariff)"
                  class="btn btn-primary ticket-action"
                >
                  {{ 'parking.tickets.getTicket' | translate }}
                </a>
              }
            </div>
          </article>
        }
        @if (!loading() && !tariffs().length) {
          @if (error()) {
            <app-ops-error-modal [error]="requestError()" fallbackKey="parking.tickets.loadError" (closed)="goBack()" />
          } @else {
            <div class="card" role="status">
              <p>{{ 'parking.tickets.empty' | translate }}</p>
            </div>
          }
        }
      </div>
    </div>
  `,
  styleUrl: './tickets.component.css',
})
export class ParkingTicketsComponent implements OnInit {
  readonly normalizeSectorColor = normalizeSectorColor;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(ParkingFlowStore);
  private readonly parkingApi = inject(ParkingApiService);
  private readonly translation = inject(TranslationService);
  readonly tariffs = signal<ParkingTicketOption[]>([]);
  readonly source = signal<'idle' | 'remote' | 'error'>('idle');
  readonly error = signal(false);
  readonly requestError = signal<unknown>(null);
  private readonly initialQuery = readParkingFlowQuery(this.route);
  readonly query = computed(() =>
    this.store.hasMinimumParkingData() ? ({ ...this.initialQuery, ...this.store.fromStore() } as ParkingFlowQuery) : this.initialQuery,
  );
  readonly loading = signal(true);
  readonly backRoute = computed(() => (this.query().selectionOrigin === 'streets' ? '/app/parking/streets' : '/app/parking'));
  readonly backParams = computed(() => {
    const query = this.query();
    return {
      ...(query.selectionOrigin === 'streets' && query['origin'] === 'map' ? { origin: 'map' } : {}),
      city: query.city,
      cityId: query.cityId,
      cityName: query.cityName,
      plate: query.plate,
      vehicleId: query.vehicleId,
      latitude: query.latitude,
      longitude: query.longitude,
    };
  });
  private currentlyLoadedPlate = '';
  private currentlyLoadedLanguage = this.translation.currentLang$();
  private initialized = false;
  private requestSequence = 0;

  readonly joinParts = joinParts;

  async ngOnInit(): Promise<void> {
    this.initialized = true;
    await this.loadTariffs();
  }

  private readonly reloadOnSelectionChange = effect(() => {
    const plate = this.query().plate;
    const language = this.translation.currentLang$();
    if (this.initialized && (plate !== this.currentlyLoadedPlate || language !== this.currentlyLoadedLanguage)) {
      void this.loadTariffs();
    }
  });

  isUnavailable(tariff: ParkingTicketOption): boolean {
    const color = normalizeSectorColor(tariff.sectorColor || this.query().sectorColor);
    return tariff.id === '0' && (!color || /^#(fff|ffffff([0-9a-f]{2})?)$/i.test(color));
  }

  goBack(): void {
    void this.router.navigate([this.backRoute()], { queryParams: this.backParams() });
  }

  async loadTariffs(): Promise<void> {
    const requestId = ++this.requestSequence;
    const query = this.query();
    const language = this.translation.currentLang$();
    this.currentlyLoadedPlate = query.plate;
    this.currentlyLoadedLanguage = language;
    this.tariffs.set([]);
    this.loading.set(true);
    this.error.set(false);
    this.requestError.set(null);
    try {
      const result = await this.parkingApi.tickets({
        contractId: Number(query.cityId || 0),
        plate: query.plate,
        zone: Number(query.sectorId || query.zoneId || 0),
        date: this.parkingApi.opsDate(this.parkingApi.serverNow()),
      });
      if (requestId !== this.requestSequence || language !== this.translation.currentLang$()) return;
      this.tariffs.set(result.data);
      this.source.set('remote');
    } catch (error) {
      if (requestId !== this.requestSequence || language !== this.translation.currentLang$()) return;
      this.tariffs.set([]);
      this.requestError.set(error);
      this.source.set('error');
      this.error.set(true);
    } finally {
      if (requestId === this.requestSequence) this.loading.set(false);
    }
  }
  withTariff(tariff: ParkingTicketOption): Record<string, string> {
    return {
      ...this.query(),
      zoneId: tariff.zoneId && tariff.zoneId > 0 ? String(tariff.zoneId) : this.query().zoneId,
      zone: tariff.zoneName || '',
      sectorId: tariff.sectorId && tariff.sectorId > 0 ? String(tariff.sectorId) : this.query().sectorId,
      sector: tariff.sectorName || '',
      ticketId: tariff.id,
      tariffId: tariff.id,
      tariff: tariff.name,
      tariffPrice: tariff.price,
      ticketBehavior: String(tariff.ticketBehavior ?? 1),
      sectorColor: tariff.sectorColor || this.query().sectorColor,
    };
  }
  onSelectTariff(tariff: ParkingTicketOption): void {
    const selected = this.withTariff(tariff);
    this.store.update({
      zoneId: selected['zoneId'],
      zoneName: selected['zone'],
      sectorId: selected['sectorId'],
      sectorName: selected['sector'],
      ticketId: tariff.id,
      ticketName: tariff.name,
      tariffId: tariff.id,
      tariffName: tariff.name,
      tariffPrice: tariff.price,
      ticketBehavior: String(tariff.ticketBehavior ?? 1),
      sectorColor: tariff.sectorColor || this.query().sectorColor,
    });
  }
}

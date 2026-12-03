import { normalizeSectorColor } from '../../../shared/utils/sector-color';
import { joinParts } from '../../../shared/utils/join-parts';
import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { formatEuro } from '../../../core/utils/euro-format';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { Component, computed, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingVehiclePickerService } from '../parking-vehicle-picker.service';
import { ParkingFlowQuery, readParkingFlowQuery } from '../parking-flow.model';
import { NoParkingTimeAvailableError, ParkingTimeStepsService } from '../parking-time-steps.service';
import type { ParkingTimeStep } from '../models/parking-time-step.model';
import { ParkingSessionService } from '../../../core/services/parking-session.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { OpsApiClient } from '../../../core/api/ops-api-client.service';
import { opsRelativeDayLabel, formatOpsTime, parseOpsDate } from '../../../core/utils/ops-date';

@Component({
  selector: 'app-parking-time-steps',
  imports: [
    OpsErrorModalComponent,
    DetailPanelHeaderComponent,
    AppIconComponent,
    RuntimeStyleDirective,
    RouterLink,
    LoaderComponent,
    NgTemplateOutlet,
    TranslatePipe,
  ],
  template: `
    <app-loader [visible]="loading()" [message]="'parking.timeSteps.loading' | translate" imageSrc="/assets/brand/login-logo.jpg" />
    <div class="page flow-page has-sticky-actions">
      <app-detail-panel-header
        [title]="'parking.timeSteps.title' | translate"
        backRoute="/app/parking/tickets"
        [backParams]="query()"
        [backDesktop]="true"
      />
      <h1 class="page-title">{{ 'parking.timeSteps.title' | translate }}</h1>
      <ng-template #timeline>
        <div class="time-line card">
          <div>
            <small>{{ 'parking.timeSteps.start' | translate }}</small
            ><strong>{{ startTime() }}</strong>
            <span class="time-day-label">{{ startDayLabel() | translate }}</span>
          </div>
          <span class="line"></span>
          <div class="duration-pill">{{ selectedStep().timeFormatted }}</div>
          <span class="line"></span>
          <div>
            <small>{{ 'parking.timeSteps.end' | translate }}</small
            ><strong>{{ endTime() }}</strong>
            <span class="time-day-label">{{ endDayLabel() | translate }}</span>
          </div>
        </div>
      </ng-template>
      <div class="context-card card">
        <strong class="sector-heading" [appRuntimeStyle]="{ '--sector-color': sectorColor() }">
          {{ joinParts([context().zone, context().sector]) }}
        </strong>
        @if (steps().length > 0) {
          <div class="mobile-timeline"><ng-container [ngTemplateOutlet]="timeline" /></div>
        }
        <div class="context-details">
          <div class="context-row">
            <app-icon name="parkLocation" />
            <span
              ><small>{{ 'parking.wizard.municipio' | translate }}</small
              ><strong>{{ context().cityName }}</strong></span
            >
          </div>
          <div class="context-vehicle">
            <button
              type="button"
              class="context-row context-row-button"
              [disabled]="!picker.canChange()"
              [attr.aria-expanded]="picker.open()"
              [attr.aria-label]="'parking.wizard.changeVehicle' | translate"
              (click)="picker.toggle()"
            >
              <app-icon name="car" />
              <span
                ><small>{{ 'parking.wizard.vehicle' | translate }}</small
                ><strong>{{ context().plate }}</strong></span
              >
              @if (picker.canChange()) {
                <span class="context-chevron" aria-hidden="true"></span>
              }
            </button>
            @if (picker.open()) {
              <div class="context-vehicle-list" role="listbox">
                @for (vehicle of picker.vehicles(); track vehicle.id) {
                  <button
                    type="button"
                    role="option"
                    class="context-vehicle-option"
                    [class.selected]="vehicle.plate === context().plate"
                    [attr.aria-selected]="vehicle.plate === context().plate"
                    (click)="picker.select(vehicle, true)"
                  >
                    <strong>{{ vehicle.plate }}</strong>
                    @if (vehicle.label) {
                      <small>{{ vehicle.label }}</small>
                    }
                  </button>
                }
              </div>
            }
          </div>
        </div>
      </div>

      @if (steps().length > 0) {
        <div class="desktop-timeline"><ng-container [ngTemplateOutlet]="timeline" /></div>

        <section class="time-selector" [attr.aria-label]="'parking.timeSteps.title' | translate">
          <div class="wheel-stage">
            @for (label of wheelLabels(); track label.index) {
              <span class="wheel-label" [appRuntimeStyle]="{ '--angle': label.angle + 'deg' }">{{ label.text }}</span>
            }
            <div
              class="time-wheel"
              [appRuntimeStyle]="{ '--progress': progressDegrees() + 'deg' }"
              (pointerdown)="startWheelSelection($event)"
              (pointermove)="moveWheelSelection($event)"
            >
              <span class="wheel-arc"></span>
              <span class="wheel-cap wheel-cap-start"></span>
              <span class="wheel-cap wheel-cap-end"></span>
              <div class="wheel-content">
                @for (dot of wheelDots; track dot) {
                  <span class="wheel-dot" [appRuntimeStyle]="{ '--index': dot }"></span>
                }
                <div class="wheel-face">
                  <button
                    type="button"
                    class="step-control step-increase"
                    [attr.aria-label]="'parking.timeSteps.increaseDuration' | translate"
                    (click)="changeTime(1)"
                    [disabled]="selectedIndex() === steps().length - 1"
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8H14M8 2V14" /></svg>
                  </button>
                  <strong aria-live="polite">{{ selectedStep().timeFormatted }}</strong>
                  <button
                    type="button"
                    class="step-control step-decrease"
                    [attr.aria-label]="'parking.timeSteps.decreaseDuration' | translate"
                    (click)="changeTime(-1)"
                    [disabled]="selectedIndex() === 0"
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8H14" /></svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      }
      @if (!loading() && error()) {
        <app-ops-error-modal [error]="requestError()" fallbackKey="parking.timeSteps.loadError" />
      }
      @if (!loading() && noExtensionAvailable()) {
        <p class="card no-extension-message" role="status">{{ 'parking.timeSteps.noExtensionAvailable' | translate }}</p>
      }
      @if (!loading() && invalidTicketBehavior()) {
        <p class="card no-extension-message" role="status">{{ 'parking.timeSteps.ticketUnavailable' | translate }}</p>
      }

      @if (canContinue()) {
        <div class="sticky-actions">
          <div class="price-card card">
            <span>{{ 'payment.total' | translate }}</span>
            <strong>{{ amountFormatted() }}</strong>
          </div>
          <a
            routerLink="/app/parking/confirm"
            [queryParams]="confirmationParams()"
            (click)="onContinue()"
            class="btn btn-primary btn-block"
            >{{ 'parking.timeSteps.continue' | translate }}</a
          >
        </div>
      }
    </div>
  `,
  styleUrl: './time-steps.component.css',
})
export class ParkingTimeStepsComponent implements OnInit, OnDestroy {
  readonly requestError = signal<unknown>(null);
  readonly picker = inject(ParkingVehiclePickerService);
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(ParkingFlowStore);
  private readonly timeStepsService = inject(ParkingTimeStepsService);
  private readonly parkingSessionService = inject(ParkingSessionService);
  private readonly api = inject(OpsApiClient);
  private readonly initialQuery: ParkingFlowQuery = readParkingFlowQuery(this.route);
  readonly query = computed(() =>
    this.store.hasMinimumParkingData()
      ? ({ ...this.initialQuery, ...this.store.fromStore() } as ParkingFlowQuery)
      : (this.initialQuery as ParkingFlowQuery),
  );
  readonly hasFlowData = computed(() => !!this.query().plate);
  readonly context = computed(() => {
    const q = this.query();
    if (this.hasFlowData()) return q;
    const parkings = this.parkingSessionService.activeParkings();
    const first = parkings[0];
    if (!first) return q;
    return {
      ...q,
      zone: q.zone || first.zone,
      street: q.street || first.street || '',
      plate: q.plate || first.plate,
      cityName: q.cityName || '',
      tariff: q.tariff || '',
    } as ParkingFlowQuery;
  });

  readonly steps = signal<ParkingTimeStep[]>([]);
  readonly joinParts = joinParts;
  readonly selectedStep = signal<ParkingTimeStep>({
    tariffType: 0,
    time: 60,
    quantity: 1,
    timeFormatted: '1h',
    hourMinute: '1:00',
    dayDescriptor: 'hoy',
    datetimeRaw: '',
    startDatetimeRaw: '',
    amount: 0,
  });
  readonly selectedIndex = computed(() => this.steps().findIndex((s) => s.time === this.selectedStep().time));
  readonly wheelDots = Array.from({ length: 12 }, (_, index) => index);
  readonly progressDegrees = computed(() => {
    const total = this.steps().length;
    return total ? ((this.selectedIndex() + 1) / total) * 360 : 0;
  });
  readonly wheelLabels = computed(() => {
    const steps = this.steps();
    const total = steps.length;
    if (!total) return [];
    const marks = 6;
    const labels = new Map<number, { index: number; text: string; angle: number }>();
    for (let mark = 1; mark <= marks; mark++) {
      const index = Math.min(total - 1, Math.max(0, Math.floor((mark / marks) * total) - 1));
      if (!labels.has(index)) labels.set(index, { index, text: steps[index].timeFormatted, angle: (mark / marks) * 360 });
    }
    return [...labels.values()];
  });
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly noExtensionAvailable = signal(false);
  readonly invalidTicketBehavior = computed(() => {
    const behavior = this.query().ticketBehavior;
    return behavior !== undefined && behavior !== '' && [0, 2, 3].includes(Number(behavior));
  });
  readonly canContinue = computed(() => {
    return !this.loading() && !this.error() && this.steps().length > 0 && this.selectedStep().time > 0 && !this.invalidTicketBehavior();
  });
  private readonly startedAt = this.api.serverNow();

  private currentlyLoadedPlate = '';
  private loadRevision = 0;

  ngOnDestroy(): void {
    this.picker.close();
  }

  async ngOnInit(): Promise<void> {
    this.currentlyLoadedPlate = this.query().plate;
    await this.loadSteps();
  }

  private readonly reloadOnVehicleChange = effect(() => {
    const plate = this.query().plate;
    if (this.store.hasTicketData() && this.currentlyLoadedPlate && plate && plate !== this.currentlyLoadedPlate) {
      this.currentlyLoadedPlate = plate;
      void this.loadSteps();
    }
  });

  private async loadSteps(): Promise<void> {
    const revision = ++this.loadRevision;
    const q = this.query();
    this.requestError.set(null);
    this.steps.set([]);
    this.loading.set(true);
    this.error.set(false);
    this.noExtensionAvailable.set(false);
    if (this.invalidTicketBehavior()) {
      this.steps.set([]);
      this.loading.set(false);
      return;
    }
    // Extensions carry the ticket identifier; OPS supplies their durations and prices.
    if (!q.tariffId) {
      this.error.set(true);
      this.loading.set(false);
      return;
    }
    const hourlyPrice = this.parsePrice(q.tariffPrice);
    try {
      const generatedSteps = await this.timeStepsService.queryTimeSteps({
        tariffId: q.tariffId,
        tariffPrice: hourlyPrice,
        contractId: Number(q.cityId || 0),
        sectorId: Number(q.sectorId || 0),
        ticketId: Number(q.ticketId || 0),
        plate: q.plate,
        startDate: this.startedAt,
        stepMinutes: this.isZarautz() ? 3 : 5,
      });
      if (revision !== this.loadRevision) return;
      this.steps.set(generatedSteps);
      if (generatedSteps[0]) this.selectedStep.set(generatedSteps[0]);
    } catch (error) {
      if (revision !== this.loadRevision) return;
      this.requestError.set(error);
      this.steps.set([]);
      if (error instanceof NoParkingTimeAvailableError) this.noExtensionAvailable.set(true);
      else this.error.set(true);
    } finally {
      if (revision === this.loadRevision) this.loading.set(false);
    }
  }

  startWheelSelection(event: PointerEvent): void {
    const wheel = event.currentTarget as HTMLElement;
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    wheel.setPointerCapture(event.pointerId);
    this.selectWheelStep(event, wheel);
  }

  moveWheelSelection(event: PointerEvent): void {
    const wheel = event.currentTarget as HTMLElement;
    if (wheel.hasPointerCapture(event.pointerId)) this.selectWheelStep(event, wheel);
  }

  private selectWheelStep(event: PointerEvent, wheel: HTMLElement): void {
    const bounds = wheel.getBoundingClientRect();
    const x = event.clientX - bounds.left - bounds.width / 2;
    const y = event.clientY - bounds.top - bounds.height / 2;
    if (Math.hypot(x, y) < bounds.width * 0.35) return;
    const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
    const steps = this.steps();
    const index = Math.floor(turn * steps.length);
    if (event.type === 'pointermove' && Math.abs(index - this.selectedIndex()) > steps.length / 2) return;
    const step = steps[index];
    if (step) this.selectedStep.set(step);
  }

  changeTime(direction: -1 | 1): void {
    const next = this.steps()[this.selectedIndex() + direction];
    if (next) this.selectedStep.set(next);
  }

  startTime(): string {
    return this.stepTime(this.selectedStep().startDatetimeRaw, this.startedAt);
  }
  startDayLabel(): string {
    const start = this.stepDate(this.selectedStep().startDatetimeRaw, this.startedAt);
    return opsRelativeDayLabel(start, this.api.serverNow());
  }
  endTime(): string {
    const step = this.selectedStep();
    const fallback = new Date(this.startedAt.getTime() + step.time * 60_000);
    return this.stepTime(step.datetimeRaw, fallback);
  }
  endDayLabel(): string {
    const step = this.selectedStep();
    const fallback = new Date(this.startedAt.getTime() + step.time * 60_000);
    return opsRelativeDayLabel(this.stepDate(step.datetimeRaw, fallback), this.api.serverNow());
  }
  amountFormatted(): string {
    return formatEuro(this.selectedStep().amount);
  }
  sectorColor(): string {
    return normalizeSectorColor(this.query().sectorColor) ?? 'var(--color-primary)';
  }
  confirmationParams(): Record<string, string> {
    const step = this.selectedStep();
    return {
      ...this.query(),
      duration: step.timeFormatted,
      startDatetimeRaw: step.startDatetimeRaw,
      endDatetimeRaw: step.datetimeRaw,
      minutes: String(step.time),
      amount: String(step.amount),
      startTime: this.startTime(),
      startDayLabel: this.startDayLabel(),
      endTime: this.endTime(),
      endDayLabel: this.endDayLabel(),
      tariffType: String(step.tariffType),
    };
  }

  onContinue(): void {
    if (!this.canContinue()) return;
    const step = this.selectedStep();
    this.store.update({
      duration: step.timeFormatted,
      minutes: String(step.time),
      amount: String(step.amount),
      startTime: this.startTime(),
      startDayLabel: this.startDayLabel(),
      endTime: this.endTime(),
      endDayLabel: this.endDayLabel(),
      tariffType: String(step.tariffType),
    });
  }

  private parsePrice(tariffPrice: string | undefined): number {
    const parsed = Number((tariffPrice?.match(/[\d,.]+/)?.[0] ?? '').replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  private isZarautz(): boolean {
    return [this.query().city, this.query().cityName].some((value) => value?.trim().toLocaleLowerCase('es') === 'zarautz');
  }
  private formatTime(date: Date): string {
    return formatOpsTime(date);
  }

  private stepTime(raw: string, fallback: Date): string {
    return this.formatTime(this.stepDate(raw, fallback));
  }

  private stepDate(raw: string, fallback: Date): Date {
    return /^\d{12}$/.test(raw) ? parseOpsDate(raw) : fallback;
  }
}

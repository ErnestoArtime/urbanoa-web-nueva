import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { ticketLocationLabel } from '../../../shared/utils/ticket-location';
import { formatEuro } from '../../../core/utils/euro-format';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { Component, computed, effect, inject, OnInit, DestroyRef, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Operation } from '../../../shared/models/operation';
import { normalizeSectorColor } from '../../../shared/utils/sector-color';
import { parseOpsDate, opsRelativeDayLabel } from '../../../core/utils/ops-date';
import { TranslationService } from '../../../core/services/translation.service';
import { ParkingFlowQuery, readParkingFlowQuery } from '../parking-flow.model';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { OperationType } from '../../../shared/models/operation-type';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { OperationsService } from '../../../core/services/operations.service';
import { VehicleService } from '../../../core/services/vehicle.service';
import { WalletService } from '../../../core/services/wallet.service';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';

@Component({
  selector: 'app-parking-success',
  imports: [OpsErrorModalComponent, RuntimeStyleDirective, RouterLink, TranslatePipe, AppIconComponent, LoaderComponent],
  template: `
    <app-loader [visible]="loadingReceipt()" [message]="'common.loading' | translate" />
    <div class="page success-page">
      <div class="success-content text-center">
        @if (!loadingReceipt()) {
          @if (receipt(); as operation) {
            <div class="success-mark"><span>✓</span><app-icon name="parkingSlip" [stroke]="false" /></div>
            <h1 class="page-title">{{ (isExtension() ? 'parking.extension.success.title' : 'parking.success.title') | translate }}</h1>
            <p class="page-subtitle">
              {{ (isExtension() ? 'parking.extension.success.subtitle' : 'parking.success.subtitle') | translate }}
            </p>
            <div class="success-ticket-shell">
              <article class="success-ticket">
                <div class="ticket-accent" [appRuntimeStyle]="{ '--sector-color': sectorColor() }">
                  {{ ticketLocationLabel(operation) }}
                </div>
                <div class="ticket-head">
                  <div class="parking-progress" aria-hidden="true" [appRuntimeStyle]="{ '--parking-progress': parkingProgress() + '%' }">
                    <span><app-icon name="car" [stroke]="false" /></span>
                  </div>
                  <div>
                    <strong>{{ query().plate }}</strong>
                    <span class="countdown">{{ countdown() }}</span>
                  </div>
                </div>
                <div class="ticket-times">
                  <div>
                    <small>{{ 'parking.success.start' | translate }}</small
                    ><strong>{{ startTime() }}</strong
                    ><span>{{ startDayLabel() }}</span>
                  </div>
                  <i></i><b>{{ query().duration }}</b
                  ><i></i>
                  <div>
                    <small>{{ 'parking.success.end' | translate }}</small
                    ><strong>{{ query().endTime }}</strong
                    ><span>{{ endDayLabel() }}</span>
                  </div>
                </div>
                <div class="ticket-cut"><div class="ticket-cut-line"></div></div>
                <div class="ticket-total">
                  <span>{{ 'parking.success.total' | translate }}</span
                  ><strong>{{ isFreeTicket() ? ('parking.tickets.free' | translate) : query().amount }}</strong>
                </div>
              </article>
            </div>
          } @else {
            <h1 class="page-title">{{ 'parking.success.receiptPending' | translate }}</h1>
            @if (requestError(); as error) {
              <app-ops-error-modal [error]="error" fallbackKey="parking.success.receiptPendingDetail" />
            } @else {
              <p role="status">{{ 'parking.success.receiptPendingDetail' | translate }}</p>
            }
            <button class="btn btn-secondary" (click)="loadReceipt()">{{ 'common.retry' | translate }}</button>
          }
          <div class="actions">
            <a routerLink="/app/parking" [replaceUrl]="true" class="btn btn-primary btn-block">
              {{ 'parking.success.goHome' | translate }}
            </a>
          </div>
        }
      </div>
    </div>
  `,
  styleUrl: './success.component.css',
})
export class ParkingSuccessComponent implements OnInit {
  readonly ticketLocationLabel = ticketLocationLabel;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly translations = inject(TranslationService);
  private readonly operations = inject(OperationsService);
  private readonly vehicles = inject(VehicleService);
  private readonly wallet = inject(WalletService);
  private readonly initialQuery = readParkingFlowQuery(this.route);
  readonly receipt = signal<Operation | null>(null);
  readonly loadingReceipt = signal(false);
  readonly requestError = signal<unknown>(null);
  readonly now = signal(Date.now());
  readonly sectorColor = computed(() => normalizeSectorColor(this.receipt()?.sectorColor));
  readonly query = computed(() => {
    const receipt = this.receipt();
    return {
      ...this.initialQuery,
      plate: receipt?.plate ?? '',
      cityName: receipt?.cityName || receipt?.contractName || '',
      startTime: receipt?.startTime || '',
      endTime: receipt?.endTime || '',
      duration: receipt?.durationLabel || '',
      amount: receipt ? formatEuro(Math.abs(receipt.amount)) : '',
    } as ParkingFlowQuery;
  });
  readonly isExtension = computed(() =>
    this.receipt() ? this.receipt()!.type === OperationType.PARKING_EXTENSION : this.initialQuery.mode === 'extension',
  );
  readonly isFreeTicket = computed(() => !!this.receipt() && Math.abs(this.receipt()!.amount) < 0.005);

  private readonly returnToStart = effect((onCleanup) => {
    if (!this.receipt() || this.loadingReceipt()) return;
    const timeout = setTimeout(() => {
      void this.router.navigate(['/app/parking'], { replaceUrl: true });
    }, 30_000);
    onCleanup(() => clearTimeout(timeout));
  });

  async ngOnInit(): Promise<void> {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
    await this.loadReceipt();
  }

  async loadReceipt(): Promise<void> {
    if (this.loadingReceipt()) return;
    const id = this.initialQuery['operationId'];
    if (!id) {
      this.receipt.set(null);
      return;
    }
    this.requestError.set(null);
    this.loadingReceipt.set(true);
    try {
      const retryDelaysMs = [0, 500, 1_500, 3_000];
      for (const [index, delayMs] of retryDelaysMs.entries()) {
        if (delayMs) await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        if (this.destroyRef.destroyed) return;
        await this.operations.load(undefined, undefined, undefined, {
          reuseRecent: index < retryDelaysMs.length - 1,
        });
        if (this.destroyRef.destroyed) return;
        const matches = this.operations
          .operations()
          .filter(
            (operation) =>
              !!id &&
              (operation.id === id || operation.operationNumber === id) &&
              [OperationType.PARKING, OperationType.PARKING_EXTENSION].includes(operation.type) &&
              (!this.initialQuery.cityId || operation.contractId === Number(this.initialQuery.cityId)),
          );
        if (this.operations.source() === 'remote' && matches.length === 1) {
          this.receipt.set(matches[0]);
          void this.wallet.load().catch(() => undefined);
          this.operations.syncActiveParkingsFromOperations(this.vehicles.vehicles());
          return;
        }
      }
      this.receipt.set(null);
      if (this.operations.source() === 'error') this.requestError.set(this.operations.responseError());
      this.operations.syncActiveParkingsFromOperations(this.vehicles.vehicles());
    } catch (error) {
      this.requestError.set(error);
      this.receipt.set(null);
    } finally {
      this.loadingReceipt.set(false);
    }
  }

  startTime(): string {
    return this.receipt()?.startTime || '';
  }

  startDayLabel(): string {
    return this.dayLabel(this.parkingDate('start'));
  }

  endDayLabel(): string {
    return this.dayLabel(this.parkingDate('end'));
  }

  private readonly parkingTime = computed(() => {
    const start = this.parkingDate('start');
    const end = this.parkingDate('end');
    return start && end ? { start: start.getTime(), end: end.getTime() } : null;
  });

  readonly parkingProgress = computed(() => {
    const interval = this.parkingTime();
    if (!interval || interval.end <= interval.start) return 0;
    return Math.max(0, Math.min(1, (interval.end - this.now()) / (interval.end - interval.start))) * 100;
  });

  readonly countdown = computed(() => {
    const interval = this.parkingTime();
    if (!interval) return '';
    const remaining = Math.max(0, Math.ceil((interval.end - Math.max(this.now(), interval.start)) / 1000));
    return [Math.floor(remaining / 3600), Math.floor((remaining % 3600) / 60), remaining % 60]
      .map((value) => String(value).padStart(2, '0'))
      .join(':');
  });

  private parkingDate(part: 'start' | 'end'): Date | null {
    const receipt = this.receipt();
    const day = part === 'start' ? receipt?.startDate : receipt?.endDate;
    const time = part === 'start' ? receipt?.startTime : receipt?.endTime;
    if (!day || !time) return null;
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(day);
    const date = match ? parseOpsDate(`${time.replace(':', '')}00${match[1]}${match[2]}${match[3].slice(-2)}`) : parseOpsDate(day);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  private dayLabel(date: Date | null): string {
    if (!date) return '';
    const label = opsRelativeDayLabel(date, new Date(this.now()));
    return label.startsWith('ops.')
      ? this.translations.translate(label)
      : new Intl.DateTimeFormat(this.locale(), { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  private locale(): string {
    return this.translations.currentLang$() === 'uk' ? 'en-GB' : this.translations.currentLang$();
  }
}

import { UnparkingDialogComponent } from '../../parking/unparking-dialog/unparking-dialog.component';
import { currentUrlSignal } from '../../../core/utils/current-url';
import { NgTemplateOutlet } from '@angular/common';
import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { joinParts } from '../../../shared/utils/join-parts';
import { EuroPipe } from '../../../shared/pipes/euro.pipe';
import { type AppIconName } from '../../../shared/icons/app-icon.component';
import { Component, computed, DestroyRef, effect, inject, OnInit, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, NavigationEnd, PRIMARY_OUTLET, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { type DateRange } from '../../../shared/components/date-range-filter/date-range-filter.component';
import { OperationType, OPERATION_TYPE_LABELS } from '../../../shared/models/operation-type';
import { UnpaidFinesService, isHistoricalUnpaidFine, operationDisplayAmount } from '../../../core/services/unpaid-fines.service';
import { OperationsService, type ActiveParking } from '../../../core/services/operations.service';
import { VehicleService } from '../../../core/services/vehicle.service';
import { ParkingSessionService } from '../../../core/services/parking-session.service';
import { NavigationToCarService } from '../../../core/services/navigation-to-car.service';
import { type Operation } from '../../../shared/models/operation';
import { SplitViewComponent } from '../../../layout/split-view/split-view.component';
import { ParkingTicketCardComponent } from '../../../shared/components/parking-ticket-card/parking-ticket-card.component';
import { ParkingFlowStore } from '../../parking/parking-flow.store';
import { OpsApiClient } from '../../../core/api/ops-api-client.service';
import { OPERATION_PERIODS, operationPeriod } from '../operation-period';

@Component({
  selector: 'app-operations-layout',
  host: { '(document:keydown.escape)': 'datesOpen.set(false)' },
  imports: [
    OpsErrorModalComponent,
    AppIconComponent,
    EuroPipe,
    RouterLink,
    RouterLinkActive,
    TranslatePipe,
    NgTemplateOutlet,
    SplitViewComponent,
    ParkingTicketCardComponent,
    UnparkingDialogComponent,
  ],
  template: `
    <app-split-view [hideList]="isDetailRoute()" [hideDetail]="!isDetailRoute()" [showOutlet]="isDetailRoute()" emptyMessageKey="ops.empty">
      <div splitList class="page ops-master">
        <header class="ops-toolbar">
          <div>
            <h1 class="page-title">{{ 'ops.title' | translate }}</h1>
            <p class="ops-range">{{ rangeLabel() }}</p>
          </div>
          <button type="button" class="ops-icon-btn" [attr.aria-label]="'ops.filterDate' | translate" (click)="openDates()">
            <app-icon name="calendarRange" [size]="24" [stroke]="false" />
          </button>
        </header>
        @if (initialLoading()) {
          <div class="operations-skeleton" role="status" aria-live="polite" [attr.aria-label]="'common.loading' | translate">
            <span class="sr-only">{{ 'common.loading' | translate }}</span>
            <div class="skeleton-card-current"></div>
            <div class="skeleton-list-row"></div>
            <div class="skeleton-list-row"></div>
            <div class="skeleton-list-row"></div>
          </div>
        }

        <div class="ops-content" [class.operations-content-hidden]="initialLoading()">
          @if (showUnpaidFines()) {
            <section class="sanctions-alert">
              <a
                routerLink="/app/operations/unpaid-fines"
                [class.active]="isUnpaidFinesRoute()"
                [attr.aria-current]="isUnpaidFinesRoute() ? 'page' : null"
                class="sanctions-alert-link"
              >
                <div class="sanctions-alert-copy">
                  <strong>{{ 'ops.unpaidFines.bannerTitle' | translate }}</strong>
                  @if (unpaidFinesCount() === 1) {
                    <span>{{ 'ops.unpaidFines.bannerCountOne' | translate }}</span>
                  } @else {
                    <span>{{ 'ops.unpaidFines.bannerCount' | translate: { count: unpaidFinesCount() } }}</span>
                  }
                </div>
                <app-icon class="sanctions-alert-icon" name="fine" [size]="45" [stroke]="false" />
              </a>
            </section>
          }

          <section class="current-section">
            <h2 class="ops-header">{{ 'ops.inProgress' | translate }}</h2>
            @if (activeParkingStatusLoading()) {
              <div
                class="skeleton-card-current active-parking-skeleton"
                role="status"
                aria-live="polite"
                [attr.aria-label]="'common.loading' | translate"
              >
                <span class="sr-only">{{ 'common.loading' | translate }}</span>
              </div>
            } @else {
              @for (parking of activeParkings(); track parking.id) {
                <app-parking-ticket-card
                  [parking]="parking"
                  variant="operations-current"
                  (leaveParking)="unparking.open($event.id)"
                  (extendTime)="onExtend($event)"
                  (goToCar)="onGoToCar($event)"
                />
              } @empty {
                @if (operationsSource() === 'error') {
                  <div class="operations-error">
                    <p class="ops-empty-live">{{ 'ops.loadError' | translate }}</p>
                    <button type="button" class="btn btn-secondary" (click)="retryOperations()">{{ 'common.retry' | translate }}</button>
                  </div>
                } @else {
                  <p class="ops-empty-live">{{ 'ops.noActive' | translate }}</p>
                }
              }
            }
          </section>

          <ul class="history-list">
            @if (historyStatus() === 'loading') {
              <li class="history-range-skeleton">
                <p role="status">{{ 'ops.loadingOperations' | translate }}</p>
                <div class="skeleton-list-row" aria-hidden="true"></div>
                <div class="skeleton-list-row" aria-hidden="true"></div>
                <div class="skeleton-list-row" aria-hidden="true"></div>
              </li>
            } @else if (historyStatus() === 'error') {
              <li class="history-empty">
                <div class="operations-error">
                  <app-ops-error-modal [error]="historyError()" fallbackKey="ops.loadError" [suspended]="unparking.active()" />
                  <button type="button" class="btn btn-secondary" (click)="retryHistory()">{{ 'common.retry' | translate }}</button>
                </div>
              </li>
            } @else {
              @for (group of groupedHistory(); track group.label) {
                <li class="history-group">
                  <h2 class="ops-header">
                    <button
                      type="button"
                      class="ops-header-toggle"
                      [attr.aria-expanded]="!collapsedGroups().has(group.label)"
                      (click)="toggleGroup(group.label)"
                    >
                      <span>{{ group.label | translate }}</span>
                      <app-icon [name]="collapsedGroups().has(group.label) ? 'add' : 'collapse'" [size]="24" [stroke]="false" />
                    </button>
                  </h2>
                  @if (!collapsedGroups().has(group.label)) {
                    <ng-container [ngTemplateOutlet]="operationRows" [ngTemplateOutletContext]="{ $implicit: group.items }" />
                  }
                </li>
              } @empty {
                <li class="history-empty">
                  @if (historyStatus() === 'idle' && operationsSource() === 'error') {
                    <div class="operations-error">
                      <app-ops-error-modal [error]="errorForDisplay()" fallbackKey="ops.loadError" [suspended]="unparking.active()" />
                      <button type="button" class="btn btn-secondary" (click)="retryOperations()">{{ 'common.retry' | translate }}</button>
                    </div>
                  } @else {
                    {{ 'ops.empty' | translate }}
                  }
                </li>
              }
            }
          </ul>
        </div>
        <a
          routerLink="/app/operations/report"
          routerLinkActive="active"
          ariaCurrentWhenActive="page"
          class="ops-fab"
          [attr.aria-label]="'ops.report' | translate"
          [attr.title]="'ops.report' | translate"
        >
          <app-icon name="download" [size]="24" [stroke]="false" />
        </a>
      </div>
      <ng-template #operationRows let-items>
        <ul class="history-group-items">
          @for (op of items; track op.id) {
            <li>
              @let amount = rowAmount(op);
              <a
                [routerLink]="['/app/operations/detail', op.id]"
                class="ops-row"
                [class.historic-fine-item]="isHistoricFine(op)"
                routerLinkActive="active"
                [routerLinkActiveOptions]="{ exact: true }"
              >
                <app-icon class="ops-row-icon" [name]="rowIcon(op)" [size]="24" [stroke]="false" />
                <div class="ops-row-body">
                  <strong>{{ operationLabel(op) | translate }}</strong>
                  @if (rowInfo(op); as info) {
                    <span class="ops-row-info">{{ info }}</span>
                  }
                  @if (rowDuration(op); as duration) {
                    <span class="ops-row-duration">{{ duration }}</span>
                  }
                </div>
                <div class="ops-row-end">
                  <span class="ops-row-date">{{ op.date }}</span>
                  <span class="ops-row-amount">
                    <span class="ops-chip" [class.ops-chip-credit]="amount > 0">{{ amount > 0 ? '+' : '' }}{{ amount | euro }}</span>
                    <app-icon name="chevrolenRight" [size]="24" [stroke]="false" />
                  </span>
                </div>
              </a>
            </li>
          }
        </ul>
      </ng-template>
    </app-split-view>
    @if (datesOpen()) {
      <div class="ops-sheet-backdrop" (click)="datesOpen.set(false)" aria-hidden="true"></div>
      <section class="ops-sheet" role="dialog" aria-modal="true" aria-labelledby="ops-sheet-title">
        <span class="ops-sheet-handle" aria-hidden="true"></span>
        <h2 id="ops-sheet-title">{{ 'ops.filterDate' | translate }}</h2>
        <label class="ops-sheet-row">
          <span>{{ 'ops.from' | translate }}</span>
          <input type="date" [value]="draftFrom()" [max]="draftTo()" (change)="draftFrom.set($any($event.target).value)" />
        </label>
        <label class="ops-sheet-row">
          <span>{{ 'ops.to' | translate }}</span>
          <input type="date" [value]="draftTo()" [min]="draftFrom()" (change)="draftTo.set($any($event.target).value)" />
        </label>
        <button type="button" class="btn btn-primary ops-sheet-accept" [disabled]="!draftValid()" (click)="acceptDates()">
          {{ 'common.accept' | translate }}
        </button>
      </section>
    }
    <app-unparking-dialog #unparking />
  `,
  styleUrl: './operations-layout.component.css',
})
export class OperationsLayoutComponent implements OnInit {
  errorForDisplay(): unknown {
    return this.operationsService.responseError?.();
  }

  private readonly api = inject(OpsApiClient);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly operationsService = inject(OperationsService);
  private readonly parkingSessionService = inject(ParkingSessionService);
  private readonly navigationToCar = inject(NavigationToCarService);
  private readonly parkingFlowStore = inject(ParkingFlowStore);
  private readonly vehicleService = inject(VehicleService);
  private readonly operations = computed(() => this.operationsService.historyOperations() ?? this.operationsService.operations());
  private readonly rangeFilter = signal<DateRange | null>(null);
  readonly collapsedGroups = signal(new Set<string>());
  readonly datesOpen = signal(false);
  readonly draftFrom = signal('');
  readonly draftTo = signal('');
  readonly draftValid = computed(() => !!this.draftFrom() && !!this.draftTo() && this.draftFrom() <= this.draftTo());
  readonly rangeLabel = computed(() => {
    const range = this.rangeFilter();
    return range ? `${this.shortDate(range.from)} - ${this.shortDate(range.to)}` : '';
  });
  private readonly unpaidFinesService = inject(UnpaidFinesService);
  private readonly finesOpenWhileFiltering = signal(false);
  readonly unpaidFinesCount = () => this.unpaidFinesService.fines().length;
  readonly historyStatus = this.operationsService.historyStatus;
  readonly historyError = this.operationsService.historyError;
  private readonly finesRangeReady = computed(() => {
    const range = this.rangeFilter();
    if (!range) return false;
    return range.from || range.to ? this.historyStatus() === 'ready' : this.unpaidFinesService.settled();
  });
  readonly showUnpaidFines = computed(
    () => this.unpaidFinesCount() > 0 && (this.finesRangeReady() || (this.finesOpenWhileFiltering() && this.isUnpaidFinesRoute())),
  );
  readonly OperationType = OperationType;
  readonly rowAmount = operationDisplayAmount;
  readonly OPERATION_TYPE_LABELS = OPERATION_TYPE_LABELS;
  readonly activeParkings = computed(() => [
    ...this.parkingSessionService.activeParkings(),
    ...this.operationsService.futureParkings(this.vehicleService.vehicles()),
  ]);
  readonly operationsSource = this.operationsService.source;
  readonly activeParkingStatusLoading = computed(() => this.operationsService.activeSource() === 'idle');
  readonly filteredOps = computed(() => this.applyFilter(this.operations()));
  readonly groupedHistory = computed(() => this.groupByPeriod(this.filteredOps()));
  readonly initialLoading = computed(
    () => this.operationsService.source() === 'idle' || (this.operationsService.loading() && this.operations().length === 0),
  );

  private readonly url = currentUrlSignal(this.router);

  private readonly finesRoute = computed(() => {
    const segments = this.router.parseUrl(this.url()).root.children[PRIMARY_OUTLET]?.segments;
    if (segments?.[0]?.path !== 'app' || segments[1]?.path !== 'operations') return null;
    if (segments[2]?.path === 'unpaid-fines') return { fineId: null };
    if (segments[2]?.path === 'unpaid-fine-detail') return { fineId: segments[3]?.path };
    return null;
  });

  private readonly syncFinesRouteWithFilter = effect(() => {
    if (!this.finesRangeReady()) return;
    const route = this.finesRoute();
    if (route && route.fineId !== null && !this.finesOpenWhileFiltering()) return;
    this.finesOpenWhileFiltering.set(false);
    if (!route) return;
    if (!this.unpaidFinesCount()) {
      void this.router.navigate(['/app/operations'], { replaceUrl: true });
    } else if (route.fineId && !this.unpaidFinesService.getFine(route.fineId)) {
      void this.router.navigate(['/app/operations/unpaid-fines'], { replaceUrl: true });
    }
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.operationsService.clearHistory());
    const today = new Date();
    const from = new Date(today);
    from.setDate(1);
    from.setMonth(from.getMonth() - 1);
    from.setDate(Math.min(today.getDate(), new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate()));
    this.onRangeChange({ from: this.dateToDmy(from), to: this.dateToDmy(today) });
    void this.reload();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        if (event.urlAfterRedirects.split('?')[0].replace(/\/$/, '') === '/app/operations') {
          this.reload();
        }
      });
  }

  openDates(): void {
    const range = this.rangeFilter();
    this.draftFrom.set(this.toIso(range?.from ?? '') ?? '');
    this.draftTo.set(this.toIso(range?.to ?? '') ?? '');
    this.datesOpen.set(true);
  }

  acceptDates(): void {
    if (!this.draftValid()) return;
    this.datesOpen.set(false);
    this.onRangeChange({ from: this.isoToDmy(this.draftFrom()), to: this.isoToDmy(this.draftTo()) });
  }

  toggleGroup(label: string): void {
    this.collapsedGroups.update((groups) => {
      const next = new Set(groups);
      if (!next.delete(label)) next.add(label);
      return next;
    });
  }

  rowIcon(op: Operation): AppIconName {
    switch (op.type) {
      case OperationType.PARKING:
      case OperationType.PARKING_EXTENSION:
        return 'parking';
      case OperationType.REFUND:
        return 'operationUnpark';
      case OperationType.TOP_UP:
      case OperationType.BALANCE_REFUND:
        return 'topUp';
      default:
        return 'fine';
    }
  }

  rowInfo(op: Operation): string {
    if (op.type === OperationType.TOP_UP || op.type === OperationType.BALANCE_REFUND) return op.cardLabel ?? '';
    return joinParts([op.cityName, op.plate], ' \u2022 ');
  }

  rowDuration(op: Operation): string {
    if (op.type !== OperationType.PARKING && op.type !== OperationType.PARKING_EXTENSION) return '';
    const duration = op.durationLabel?.replace(/ (h|min)\b/g, '$1') ?? '';
    return duration && op.type === OperationType.PARKING_EXTENSION ? `+${duration}` : duration;
  }

  private async reload(): Promise<void> {
    await Promise.allSettled([
      this.operationsService.load(undefined, undefined, undefined, { reuseRecent: true }),
      this.vehicleService.load({ reuseRecent: true }),
    ]);
    await this.operationsService.loadDashboardParkingStatuses(this.vehicleService.vehicles());
  }

  retryOperations(): void {
    void this.operationsService.load();
  }

  isDetailRoute = () => {
    const path = this.url().split('?')[0].replace(/\/$/, '');
    return path !== '/app/operations';
  };

  isUnpaidFinesRoute = () => this.finesRoute() !== null;

  onRangeChange(range: DateRange): void {
    this.finesOpenWhileFiltering.set(this.isUnpaidFinesRoute() && this.showUnpaidFines());
    this.rangeFilter.set(range);
    this.loadHistoryRange(range);
  }

  retryHistory(): void {
    const range = this.rangeFilter();
    if (range) this.loadHistoryRange(range);
  }

  private loadHistoryRange(range: DateRange): void {
    if (!range.from && !range.to) {
      this.operationsService.clearHistory();
      return;
    }
    const year = new Date().getFullYear();
    void this.operationsService.loadHistory(this.toIso(range.from) ?? `${year}-01-01`, this.toIso(range.to) ?? `${year}-12-31`);
  }

  private toIso(value: string): string | null {
    const [day, month, year] = value.split('/').map(Number);
    if (!day || !month || !year) return null;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  onExtend(parking: ActiveParking): void {
    if (parking.extension !== 2) return;
    if (!this.parkingFlowStore.startExtension(parking)) return;
    void this.router.navigate(['/app/parking/time-steps'], { queryParams: this.parkingFlowStore.toQueryParams() });
  }

  onGoToCar(parking: ActiveParking): void {
    this.navigationToCar.open({
      latitude: parking.latitude,
      longitude: parking.longitude,
      label: parking.plate,
    });
  }

  operationLabel(op: Operation): string {
    if (op.type === OperationType.UNPAID_FINES) return isHistoricalUnpaidFine(op) ? 'ops.fineDetail.sanction' : 'ops.type.sanciones';
    return OPERATION_TYPE_LABELS[op.type];
  }

  isHistoricFine(op: Operation): boolean {
    return isHistoricalUnpaidFine(op);
  }

  private applyFilter(list: Operation[]): Operation[] {
    const { from, to } = this.rangeFilter() ?? {};
    const history = list.filter((op) => {
      if (op.type === OperationType.UNPAID_FINES) return isHistoricalUnpaidFine(op);
      return op.timePeriod !== 2 && op.timePeriod !== 3;
    });
    const sorted = history.sort((a, b) => this.operationsService.operationTimestamp(b) - this.operationsService.operationTimestamp(a));

    if (!from && !to) {
      return sorted;
    }

    return sorted.filter((op) => {
      const opDate = this.parseDate(op.date);
      if (from && opDate < this.parseDate(from)) return false;
      if (to && opDate > this.parseDate(to)) return false;
      return true;
    });
  }

  private groupByPeriod(list: Operation[]): { label: string; items: Operation[] }[] {
    const now = this.api.serverNow();
    const groups = new Map<string, Operation[]>(OPERATION_PERIODS.map((label) => [label, []]));
    for (const op of list) {
      groups.get(operationPeriod(op.date, now))!.push(op);
    }
    return [...groups.entries()].filter(([, items]) => items.length > 0).map(([label, items]) => ({ label, items }));
  }

  private shortDate(value: string): string {
    const [day, month, year] = value.split('/').map(Number);
    return day && month && year ? `${day}/${month}/${year}` : '';
  }

  private isoToDmy(iso: string): string {
    const [year, month, day] = iso.split('-');
    return `${day}/${month}/${year}`;
  }

  private dateToDmy(d: Date): string {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }

  private parseDate(d: string): Date {
    if (d.includes('/')) {
      const [day, month, year] = d.split('/').map(Number);
      return new Date(year, month - 1, day, 12, 0, 0, 0);
    }
    const [year, month, day] = d.split('-').map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }
}

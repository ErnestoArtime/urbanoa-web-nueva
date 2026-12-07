import { SwipeToPayComponent } from '../../../shared/components/swipe-to-pay/swipe-to-pay.component';
import { formatEuroNumber } from '../../../core/utils/euro-format';
import { EuroPipe } from '../../../shared/pipes/euro.pipe';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { Location } from '@angular/common';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { canMoveFineToHistory, FineStatus, UnpaidFinesService } from '../../../core/services/unpaid-fines.service';
import { WalletService } from '../../../core/services/wallet.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { ResultModalComponent } from '../../../shared/components/result-modal/result-modal.component';
import { TranslationService } from '../../../core/services/translation.service';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { OperationsService } from '../../../core/services/operations.service';
import { OperationType } from '../../../shared/models/operation-type';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import { isCardUsable } from '../../../core/utils/card-expiry';
import { LocationMap } from '../../../shared/components/location-map/location-map';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { OperationIconComponent } from '../../../shared/components/operation-icon/operation-icon.component';
import { formatFineDate } from '../../../shared/utils/fine-date';
import { PaymentChallengeService } from '../../../core/services/payment-challenge.service';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-unpaid-fine-detail',
  imports: [
    EuroPipe,
    SwipeToPayComponent,
    RouterLink,

    TranslatePipe,
    LoaderComponent,
    DetailPanelHeaderComponent,
    ResultModalComponent,
    LocationMap,
    AppIconComponent,
    OperationIconComponent,
  ],
  template: `
    <app-loader [visible]="paying() || movingToHistory()" [message]="'common.loading' | translate" />
    @if (errorMessage(); as error) {
      <app-result-modal
        type="error"
        [title]="'ops.fineDetail.errorTitle' | translate"
        [message]="error"
        [primaryText]="'common.close' | translate"
        (primaryAction)="dismissError()"
      />
    } @else if (acknowledged()) {
      <app-result-modal
        type="success"
        [title]="'ops.fineDetail.acknowledgedTitle' | translate"
        [message]="'ops.fineDetail.acknowledgedMessage' | translate"
        [primaryText]="hasOtherFines() ? ('ops.unpaidFines.back' | translate) : ('ops.unpaidFines.goToOperations' | translate)"
        (primaryAction)="leaveResolvedFine()"
      />
    } @else if (!paid()) {
      <div class="page fine-detail-page">
        <app-detail-panel-header [title]="'ops.fineDetail.title' | translate" backRoute="/app/operations/unpaid-fines" />
        @if (fine) {
          <div class="fine-detail-scroll">
            <section class="fine-detail-intro">
              <div class="fine-detail-kind">
                <app-operation-icon [type]="operationType.UNPAID_FINES" />
                <strong>{{ 'ops.fineDetail.sanction' | translate }}</strong>
              </div>
              @if (fine.status === fineStatus.PAYABLE && fine.discountPercent && fine.originalAmount) {
                <del class="fine-original-amount">{{ fine.originalAmount }}</del>
                <div class="fine-early-payment">
                  <span>{{ 'ops.fineDetail.earlyPayment' | translate }}</span>
                  <strong class="fine-detail-amount">{{ fine.amount }}</strong>
                </div>
              } @else {
                <strong class="fine-detail-amount">{{ fine.amount }}</strong>
              }
            </section>
            @if (fine.status === fineStatus.PAYABLE && fine.earlyPaymentDeadline) {
              <div class="fine-detail-row">
                <span class="fine-detail-row-icon"><app-icon name="schedule" [stroke]="false" /></span>
                <div>
                  <span>{{ 'ops.fineDetail.earlyPaymentEnd' | translate }}</span
                  ><strong>{{ displayDate(fine.earlyPaymentDeadline) }}</strong>
                </div>
              </div>
            }
            @if (fine.status !== fineStatus.PAYABLE) {
              @if (fine.earlyPaymentDeadline) {
                <div class="fine-detail-row">
                  <span class="fine-detail-row-icon"><app-icon name="schedule" [stroke]="false" /></span>
                  <div>
                    <span>{{ 'ops.fineDetail.earlyPaymentEnd' | translate }}</span
                    ><strong>{{ displayDate(fine.earlyPaymentDeadline) }}</strong>
                  </div>
                </div>
              }
              <div class="fine-detail-message">
                <span class="fine-detail-row-icon"><app-icon name="warning" [stroke]="false" /></span>
                <p>{{ 'ops.fineDetail.statusMessage.' + fine.status | translate }}</p>
              </div>
            }
            <section class="fine-detail-info" [attr.aria-label]="'ops.fineDetail.title' | translate">
              <div class="fine-detail-row">
                <span class="fine-detail-row-icon">#</span>
                <div>
                  <span>{{ 'ops.fineDetail.fineNumber' | translate }}</span
                  ><strong>{{ fine.fineNumber }}</strong>
                </div>
              </div>
              <div class="fine-detail-row">
                <span class="fine-detail-row-icon"><app-icon name="vehicle" [stroke]="false" /></span>
                <div>
                  <span>{{ 'ops.fineDetail.plate' | translate }}</span
                  ><strong>{{ fine.plate }}</strong>
                </div>
              </div>
              <div class="fine-detail-row">
                <span class="fine-detail-row-icon"><app-icon name="dateRange" [stroke]="false" /></span>
                <div>
                  <span>{{ 'ops.detail.datetime' | translate }}</span
                  ><strong>{{ displayDate(fine.date) }}</strong>
                </div>
              </div>
              <div class="fine-detail-row">
                <span class="fine-detail-row-icon"><app-icon name="location" [stroke]="false" /></span>
                <div>
                  <span>{{ fine.zoneName || ('ops.fineDetail.location' | translate) }}</span
                  ><strong>{{ fine.location }}</strong>
                </div>
              </div>
            </section>
            @if (fineCoordinates(); as coordinates) {
              <app-location-map
                [latitude]="coordinates.latitude"
                [longitude]="coordinates.longitude"
                [label]="'ops.detail.fineMapAria' | translate"
              />
            }
            @if (fine.status === fineStatus.PAYABLE) {
              <div class="mt-2 card payment-breakdown-card">
                <div class="payment-breakdown-row">
                  <span class="payment-breakdown-label">{{ 'ops.fineDetail.availableBalance' | translate }}</span>
                  <span class="payment-breakdown-value">{{ walletService.balance() | euro }}</span>
                </div>
              </div>
              @if (insufficientFunds()) {
                <fieldset class="payment-card-selector">
                  <legend>{{ 'ops.fineDetail.cardForPayment' | translate }}</legend>
                  @for (card of walletService.cards(); track card.id) {
                    <label
                      class="payment-card-option"
                      [class.selected]="effectiveCardId() === card.id"
                      [class.disabled]="!isCardUsable(card)"
                      ><input
                        type="radio"
                        name="fine-card"
                        [checked]="effectiveCardId() === card.id"
                        [disabled]="!isCardUsable(card)"
                        (change)="selectedCardId.set(card.id)"
                      /><span
                        ><strong>{{ card.brand }} •••• {{ card.last4 }}</strong
                        ><small>{{ 'ops.fineDetail.expires' | translate: { date: card.expiryDate } }}</small></span
                      ></label
                    >
                  }
                </fieldset>
              }
            }
          </div>
          <footer class="fine-detail-footer">
            @if (fine.status === fineStatus.PAYABLE) {
              <app-swipe-to-pay
                [label]="payLabel(fine.amount)"
                [disabled]="paying() || !connectivity.online() || (insufficientFunds() && !effectiveCardId())"
                (complete)="pay()"
              />
            } @else if (canMoveToHistory()) {
              <button
                type="button"
                class="btn btn-primary btn-block fine-understood-button"
                (click)="acknowledgeExpired()"
                [disabled]="movingToHistory()"
              >
                {{ 'ops.fineDetail.understood' | translate }}
              </button>
            }
          </footer>
        } @else {
          <p class="mt-2 text-muted">{{ 'ops.unpaidFines.notFound' | translate }}</p>
          <a routerLink="/app/operations" [replaceUrl]="true" class="btn btn-primary btn-block mt-2">{{
            'ops.unpaidFines.goToOperations' | translate
          }}</a>
        }
      </div>
    } @else {
      <app-result-modal
        type="success"
        [title]="'ops.fineDetail.paid' | translate"
        [message]="successMessage()"
        [primaryText]="hasOtherFines() ? ('ops.unpaidFines.back' | translate) : ('ops.unpaidFines.goToOperations' | translate)"
        (primaryAction)="leaveResolvedFine()"
      />
    }
  `,
  styleUrl: './unpaid-fine-detail.component.css',
})
export class UnpaidFineDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly unpaidFinesService = inject(UnpaidFinesService);
  private readonly translationService = inject(TranslationService);
  private readonly paymentChallenge = inject(PaymentChallengeService);
  private readonly authService = inject(AuthService);
  readonly walletService = inject(WalletService);
  readonly connectivity = inject(ConnectivityService);
  readonly fineStatus = FineStatus;
  readonly operationType = OperationType;

  private readonly params = toSignal(this.route.paramMap);
  get fineId(): string {
    return this.params()?.get('id') ?? '';
  }
  get fine() {
    return this.unpaidFinesService.getFine(this.fineId);
  }
  readonly paid = signal(false);
  readonly acknowledged = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly movingToHistory = signal(false);
  readonly paying = signal(false);
  readonly hasOtherFines = computed(() => this.unpaidFinesService.fines().some(({ id }) => id !== this.fineId));
  readonly canMoveToHistory = computed(() => {
    const fine = this.fine;
    return Boolean(
      fine && canMoveFineToHistory({ type: OperationType.UNPAID_FINES, fineStatus: fine.status, timePeriod: fine.timePeriod }),
    );
  });
  private readonly swipe = viewChild(SwipeToPayComponent);
  readonly selectedCardId = signal(this.walletService.defaultCardId());
  readonly isCardUsable = isCardUsable;
  readonly usableCards = computed(() => this.walletService.cards().filter((card) => isCardUsable(card)));
  readonly numericAmount = computed(() => {
    if (!this.fine) return 0;
    return this.fine.amountValue;
  });
  readonly fineCoordinates = computed(() => {
    const fine = this.fine;
    if (!fine) return null;
    const { latitude, longitude } = fine;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude!) > 90 ||
      Math.abs(longitude!) > 180 ||
      (latitude === 0 && longitude === 0)
    )
      return null;
    return { latitude: latitude!, longitude: longitude! };
  });
  readonly walletAmount = computed(() => Math.min(this.walletService.balance(), this.numericAmount()));
  readonly cardAmount = computed(() => Math.max(0, this.numericAmount() - this.walletAmount()));

  readonly capturedWalletAmount = signal(0);
  readonly capturedCardAmount = signal(0);
  private readonly paidFine = signal<{ plate: string; location: string } | undefined>(undefined);

  constructor() {
    const operationsService = inject(OperationsService);
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((id) => {
        this.paid.set(false);
        this.acknowledged.set(false);
        this.errorMessage.set(null);
        this.selectedCardId.set(this.walletService.defaultCardId());
        if (id) void operationsService.loadDetail(id);
      });
  }

  readonly displayDate = (value: string) => formatFineDate(value, this.translationService.currentLang$());

  readonly successMessage = computed(() => {
    const wallet = this.capturedWalletAmount();
    const card = this.capturedCardAmount();
    const params = {
      plate: this.paidFine()?.plate ?? '',
      location: this.paidFine()?.location ?? '',
      wallet: formatEuroNumber(wallet),
      card: formatEuroNumber(card),
    };
    if (card > 0) {
      return this.translationService.translate('ops.fineDetail.paidWithWalletAndCard', params);
    }
    return this.translationService.translate('ops.fineDetail.paidWithWallet', params);
  });

  readonly insufficientFunds = computed(() => this.cardAmount() > 0);
  readonly effectiveCardId = computed(() => {
    const cards = this.usableCards();
    return cards.find(({ id }) => id === this.selectedCardId())?.id ?? cards[0]?.id ?? '';
  });

  payLabel(amount: string): string {
    return this.translationService.translate('ops.fineDetail.swipeToPay').replace('%s', () => amount);
  }

  async pay(): Promise<void> {
    if (this.paying() || this.movingToHistory() || this.paid()) return;
    if (!this.connectivity.online()) {
      this.errorMessage.set(this.translationService.translate('connectivity.offline'));
      return;
    }
    const fine = this.fine;
    if (!fine || fine.status !== FineStatus.PAYABLE) return;
    const walletAmt = this.walletAmount();
    const cardAmt = this.cardAmount();
    this.paying.set(true);
    this.paymentChallenge.clear();
    try {
      const result = await this.unpaidFinesService.payFine(fine.id, this.effectiveCardId());
      if (this.fineId !== fine.id) return;
      if (result.challengeUrl) {
        this.paymentChallenge.begin({
          kind: 'fine',
          returnUrl: `/app/operations/unpaid-fine-detail/${encodeURIComponent(fine.id)}`,
          amount: this.numericAmount(),
        });
        try {
          this.authService.preparePaymentRedirect(result.challengeUrl);
          window.location.assign(result.challengeUrl);
        } catch (error) {
          this.paymentChallenge.clear();
          throw error;
        }
        return;
      }
      if (result.success) {
        this.paidFine.set(fine);
        this.capturedWalletAmount.set(walletAmt);
        this.capturedCardAmount.set(cardAmt);
        this.paid.set(true);
        return;
      }
      this.errorMessage.set(apiErrorMessage(result.error, this.translationService));
    } catch (error) {
      this.errorMessage.set(apiErrorMessage(error, this.translationService));
    } finally {
      this.paying.set(false);
      this.swipe()?.reset();
    }
  }

  async acknowledgeExpired(): Promise<void> {
    if (!this.fine || this.movingToHistory() || this.paying()) return;
    this.movingToHistory.set(true);
    try {
      const result = await this.unpaidFinesService.acknowledgeExpired(this.fineId);
      if (result.success) {
        this.acknowledged.set(true);
        return;
      }
      this.errorMessage.set(apiErrorMessage(result.error, this.translationService));
    } finally {
      this.movingToHistory.set(false);
    }
  }

  leaveResolvedFine(): void {
    const state = this.location.getState() as { fromFinesList?: boolean } | null;
    if (state?.fromFinesList) {
      this.location.back();
      return;
    }
    const target = this.hasOtherFines() ? '/app/operations/unpaid-fines' : '/app/operations';
    void this.router.navigate([target], { replaceUrl: true });
  }

  dismissError(): void {
    this.errorMessage.set(null);
  }
}

import { joinParts } from '../../../shared/utils/join-parts';
import { normalizeSectorColor } from '../../../shared/utils/sector-color';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import { formatEuro, formatEuroNumber } from '../../../core/utils/euro-format';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { WalletManagerModalComponent } from '../../account/wallet-manager-modal/wallet-manager-modal.component';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { Component, computed, inject, OnInit, signal, ViewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { PaymentSummaryComponent } from '../../../shared/components/payment-summary/payment-summary.component';
import { SwipeToPayComponent } from '../../../shared/components/swipe-to-pay/swipe-to-pay.component';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingFlowQuery, readParkingFlowQuery } from '../parking-flow.model';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { WalletService } from '../../../core/services/wallet.service';
import { ParkingApiService } from '../../../core/services/parking-api.service';
import { ParkingTicketStoreService } from '../../../core/services/parking-ticket-store.service';
import { OperationsService } from '../../../core/services/operations.service';
import { ResultModalComponent } from '../../../shared/components/result-modal/result-modal.component';
import { isCardUsable } from '../../../core/utils/card-expiry';
import { TranslationService } from '../../../core/services/translation.service';
import { PaymentChallengeService } from '../../../core/services/payment-challenge.service';
import { AuthService } from '../../../core/services/auth.service';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';

@Component({
  selector: 'app-parking-confirm',
  imports: [
    DetailPanelHeaderComponent,
    RuntimeStyleDirective,
    WalletManagerModalComponent,
    ResultModalComponent,

    LoaderComponent,
    PaymentSummaryComponent,
    SwipeToPayComponent,
    AppIconComponent,
    TranslatePipe,
  ],
  template: `
    <div class="page flow-page confirm-page has-sticky-actions">
      <app-loader [visible]="loading()" [message]="'parking.confirm.loading' | translate" imageSrc="/assets/brand/login-logo.jpg" />
      <app-detail-panel-header
        [title]="'parking.confirm.title' | translate"
        backRoute="/app/parking/time-steps"
        [backParams]="query()"
        [backDesktop]="true"
      />
      <h1 class="page-title">{{ 'parking.confirm.title' | translate }}</h1>
      @if (submitError(); as error) {
        <app-result-modal
          type="error"
          [title]="'ops.fineDetail.errorTitle' | translate"
          [message]="error"
          [primaryText]="'common.accept' | translate"
          (primaryAction)="dismissSubmitError()"
        />
      }

      <div class="card summary">
        <strong class="zone-heading" [appRuntimeStyle]="{ '--sector-color': sectorColor() }">
          {{ joinParts([query().zone, query().sector]) }}
        </strong>
        <div class="confirmation-timeline">
          <div>
            <small>{{ 'parking.timeSteps.start' | translate }}</small>
            <strong>{{ query().startTime }}</strong>
            <small>{{ dayLabel(query().startDayLabel) }}</small>
          </div>
          <strong class="confirmation-duration">{{ query().duration }}</strong>
          <div>
            <small>{{ 'parking.timeSteps.end' | translate }}</small>
            <strong>{{ query().endTime }}</strong>
            <small>{{ dayLabel(query().endDayLabel) }}</small>
          </div>
        </div>
        @if (query().cityName) {
          <p class="confirmation-context">
            <app-icon name="parkLocation" />
            <span>{{ 'account.taxData.city' | translate }}</span
            ><strong>{{ query().cityName }}</strong>
          </p>
        }
        <p class="confirmation-context">
          <app-icon name="car" />
          <span>{{ 'parking.confirm.vehicle' | translate }}</span
          ><strong>{{ query().plate }}</strong>
        </p>
        <p class="total-row">
          <span>{{ 'payment.total' | translate }}</span
          ><strong>{{ formatEuro(totalAmount()) }}</strong>
        </p>
        @if (walletUsed() > 0) {
          <button
            type="button"
            class="mobile-confirm-detail mobile-wallet-button"
            [attr.aria-label]="'parking.confirm.changePayment' | translate"
            [disabled]="loading()"
            (click)="walletManagerOpen.set(true)"
          >
            <app-icon name="wallet" [stroke]="false" />
            <span>{{ 'parking.confirm.useWallet' | translate }}</span>
            <strong>{{ 'parking.confirm.balanceAvailable' | translate: { amount: formatEuro(walletService.balance()) } }}</strong>
          </button>
        }
        <div class="mobile-confirm-detail mobile-duration">
          <app-icon name="clock" [stroke]="false" />
          <strong>{{ query().duration }}</strong>
          <span>{{ 'parking.timeSteps.end' | translate }}: {{ query().endTime }}</span>
        </div>
      </div>

      <app-payment-summary [wallet]="wallet()" [totalAmount]="totalAmount()" [class.mobile-card-details]="requiresCard()">
        <section class="payment-selector" [class.empty-payment]="requiresCard() && !usableCards().length">
          @if (requiresCard() && usableCards().length > 1) {
            <p class="card-needed">{{ 'payment.chooseCard' | translate: { amount: formatEuroNumber(cardAmount()) } }}</p>
            @for (card of walletService.cards(); track card.id) {
              <label class="payment-option" [class.selected]="selectedCard().id === card.id" [class.disabled]="!isCardUsable(card)">
                <input
                  type="radio"
                  name="parking-payment"
                  [value]="card.id"
                  [checked]="selectedCard().id === card.id"
                  [disabled]="!isCardUsable(card)"
                  (change)="selectedCardId.set(card.id)"
                />
                <span>{{ card.brand }} •••• {{ card.last4 }}</span
                ><small>{{ 'payment.cardExpiry' | translate: { date: card.expiryDate } }}</small>
              </label>
            }
          }
        </section>
        @if (walletUsed() > 0) {
          <p class="remaining-balance">
            <span>{{ 'parking.confirm.remainingBalance' | translate }}</span>
            <strong>{{ formatEuro(walletService.balance() - walletUsed()) }}</strong>
          </p>
        }
      </app-payment-summary>

      <div class="sticky-actions" [attr.aria-busy]="loading()">
        <div class="mobile-payment-totals">
          <p class="payment-total">
            <span>{{ 'payment.total' | translate }}</span>
            <strong>{{ formatEuro(totalAmount()) }}</strong>
          </p>
          <p>
            <span>{{ 'payment.methodLabel' | translate }}</span>
            @if (totalAmount() <= 0) {
              <strong>{{ 'payment.free' | translate }}</strong>
            } @else if (!requiresCard()) {
              <strong>{{ 'payment.wallet' | translate }}</strong>
            } @else if (walletUsed() > 0) {
              <strong>{{ 'payment.mixed' | translate }}</strong>
            } @else if (selectedCard().last4) {
              <strong>{{ selectedCard().brand }} •••• {{ selectedCard().last4 }}</strong>
            } @else {
              <strong>{{ 'dashboard.cardEmptyTitle' | translate }}</strong>
            }
          </p>
          @if (walletUsed() > 0) {
            <p>
              <span>{{ 'payment.wallet' | translate }}</span>
              <strong>−{{ formatEuro(walletUsed()) }}</strong>
            </p>
            <p class="payment-balance">
              <span>{{ 'parking.confirm.remainingBalance' | translate }}</span>
              <strong>{{ formatEuro(walletService.balance() - walletUsed()) }}</strong>
            </p>
          }
        </div>
        <app-swipe-to-pay
          #swipePay
          [disabled]="loading() || walletService.loading() || walletManagerOpen() || !connectivity.online()"
          [label]="loading() ? ('parking.confirm.loading' | translate) : backendConfirmed() ? ('common.retry' | translate) : swipeLabel()"
          [completedLabel]="
            loading() ? ('parking.confirm.loading' | translate) : backendConfirmed() ? ('common.retry' | translate) : undefined
          "
          (complete)="onSwipeComplete()"
        />
      </div>

      <button
        type="button"
        class="btn btn-ghost change-payment"
        [class.mobile-card-details]="requiresCard()"
        [disabled]="loading()"
        (click)="walletManagerOpen.set(true)"
      >
        {{ 'parking.confirm.changePayment' | translate }}
      </button>
      @if (walletManagerOpen()) {
        <app-wallet-manager-modal (closed)="walletManagerOpen.set(false)" />
      }
      @if (paymentAlertOpen()) {
        <app-result-modal
          type="warning"
          [title]="'payment.insufficient.title' | translate"
          [message]="'payment.insufficient.message' | translate"
          [primaryText]="'common.accept' | translate"
          [secondaryText]="'common.cancel' | translate"
          (primaryAction)="openPaymentMethods()"
          (secondaryAction)="paymentAlertOpen.set(false)"
        />
      }
    </div>
  `,
  styleUrl: './confirm.component.css',
})
export class ParkingConfirmComponent implements OnInit {
  readonly joinParts = joinParts;
  readonly formatEuro = formatEuro;
  readonly formatEuroNumber = formatEuroNumber;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(ParkingFlowStore);
  readonly walletService = inject(WalletService);
  readonly connectivity = inject(ConnectivityService);
  private readonly parkingApi = inject(ParkingApiService);
  private readonly ticketStore = inject(ParkingTicketStoreService);
  private readonly operations = inject(OperationsService);
  private readonly translations = inject(TranslationService);
  private readonly paymentChallenge = inject(PaymentChallengeService);
  private readonly authService = inject(AuthService);
  @ViewChild(SwipeToPayComponent) swipePay!: SwipeToPayComponent;
  private readonly initialQuery = readParkingFlowQuery(this.route);
  readonly query = computed(() =>
    this.store.hasMinimumParkingData() ? ({ ...this.initialQuery, ...this.store.fromStore() } as ParkingFlowQuery) : this.initialQuery,
  );
  readonly selectedCardId = signal(this.walletService.defaultCardId());
  readonly isCardUsable = isCardUsable;
  readonly usableCards = computed(() => this.walletService.cards().filter((card) => isCardUsable(card)));
  readonly selectedCard = computed(
    () => this.usableCards().find((card) => card.id === this.selectedCardId()) ?? this.walletService.mainCard,
  );
  readonly wallet = computed(() => ({
    balance: this.walletService.balance(),
    mainCard: this.selectedCard(),
  }));
  readonly walletManagerOpen = signal(false);
  readonly paymentAlertOpen = signal(false);
  readonly loading = signal(false);
  readonly submitError = signal<string | null>(null);
  private confirmationPending = false;
  readonly backendConfirmed = signal(false);
  private confirmedReceipt: { walletAmount: number; operationId?: number | string } | null = null;

  private async showConfirmedReceipt(): Promise<void> {
    if (!this.confirmedReceipt) return;
    this.loading.set(true);
    this.submitError.set(null);
    try {
      await this.finishConfirmation(this.confirmedReceipt.walletAmount, this.confirmedReceipt.operationId);
    } catch {
      // Receipt rendering/navigation cannot change a confirmed OPS payment into an uncertain one.
      this.submitError.set(this.translations.translate('errors.server'));
    } finally {
      this.loading.set(false);
      this.swipePay.reset();
    }
  }

  readonly totalAmount = computed(() => {
    const raw = this.query().amount?.replace('€', '').replace(',', '.').trim();
    return raw ? parseFloat(raw) : 0;
  });
  readonly cardAmount = computed(() => Math.max(0, this.totalAmount() - this.walletService.balance()));
  readonly walletUsed = computed(() => Math.max(0, this.totalAmount() - this.cardAmount()));
  readonly swipeLabel = computed(() =>
    this.translations.translate('parking.confirm.swipeToPay').replace('%s', () => formatEuro(this.totalAmount())),
  );
  readonly requiresCard = computed(() => this.cardAmount() > 0);

  dayLabel(value?: string): string {
    if (!value) return '';
    return value.startsWith('ops.') ? this.translations.translate(value) : value;
  }

  async ngOnInit(): Promise<void> {
    if (!this.walletService.loading()) await this.walletService.load();
    if (!this.selectedCardId()) this.selectedCardId.set(this.walletService.defaultCardId());
  }

  sectorColor(): string {
    return normalizeSectorColor(this.query().sectorColor) ?? 'var(--color-primary)';
  }

  async onSwipeComplete(): Promise<void> {
    if (this.confirmationPending || this.walletService.loading() || this.walletManagerOpen()) return;
    if (!this.connectivity.online()) {
      this.submitError.set(this.translations.translate('connectivity.offline'));
      return;
    }
    if (this.backendConfirmed()) {
      await this.showConfirmedReceipt();
      return;
    }
    const amount = this.totalAmount();
    const cards = this.usableCards();
    if (this.requiresCard() && !cards.length) {
      this.paymentAlertOpen.set(true);
      this.swipePay.reset();
      return;
    }
    if (this.requiresCard()) {
      const selected = cards.find((card) => card.id === this.selectedCardId()) ?? this.selectedCard();
      if (!selected?.id) return;
      this.selectedCardId.set(selected.id);
    }
    const walletAmount = Math.min(amount, this.walletService.balance());
    this.confirmationPending = true;
    this.loading.set(true);
    this.submitError.set(null);
    this.paymentChallenge.clear();
    try {
      const confirmation = {
        contractId: Number(this.query().cityId || 0),
        plate: this.query().plate,
        sector: Number(this.query().sectorId || 0),
        quantity: Math.round(amount * 100),
        tariffType: Number(this.query().tariffType || 0),
        date: this.parkingApi.opsDate(this.parkingApi.serverNow()),
        time: Number(this.query().minutes || 0),
        latitude: Number(this.query().latitude || 0),
        longitude: Number(this.query().longitude || 0),
        street: this.query().street,
        payMethodId: Number(this.selectedCardId() || 0),
        reference: this.query().mode === 'extension' ? this.query().opBaseId || '' : '',
      };
      const result =
        this.query().mode === 'extension'
          ? await this.parkingApi.confirmExtension({ ...confirmation, latitude: 0, longitude: 0, street: '' })
          : await this.parkingApi.confirmParking(confirmation);
      if (!result.success) {
        this.submitError.set(apiErrorMessage(result.error, this.translations, {}, 'parking.confirm.operationError'));
        await Promise.allSettled([this.operations.load(), this.walletService.load()]);
        return;
      }
      if (result.challengeUrl) {
        this.paymentChallenge.begin({
          kind: this.query().mode === 'extension' ? 'parking-extension' : 'parking',
          returnUrl: '/app/operations',
          amount,
          ...(result.operationId !== undefined ? { operationId: String(result.operationId) } : {}),
        });
        this.authService.preparePaymentRedirect(result.challengeUrl);
        window.location.assign(result.challengeUrl);
        return;
      }

      this.confirmedReceipt = { walletAmount, operationId: result.operationId };
      this.backendConfirmed.set(true);
      this.paymentChallenge.begin({
        kind: this.query().mode === 'extension' ? 'parking-extension' : 'parking',
        returnUrl: '/app/operations',
        amount,
      });
      this.paymentChallenge.confirm(result.operationId);
      await this.showConfirmedReceipt();
    } catch (error) {
      this.submitError.set(apiErrorMessage(error, this.translations, {}, 'errors.server'));
    } finally {
      this.loading.set(false);
      this.confirmationPending = false;
      this.swipePay.reset();
    }
  }

  openPaymentMethods(): void {
    this.paymentAlertOpen.set(false);
    this.walletManagerOpen.set(true);
  }

  dismissSubmitError(): void {
    this.submitError.set(null);
  }

  openOperations(): void {
    void this.router.navigate(['/app/operations']);
  }

  private async finishConfirmation(walletAmount: number, operationId?: number | string): Promise<void> {
    const paymentQuery = {
      ...this.query(),
      operationId: operationId ?? '',
      paymentWalletAmount: walletAmount.toFixed(2),
      paymentCardAmount: this.cardAmount().toFixed(2),
      paymentCardId: this.requiresCard() ? this.selectedCardId() : '',
      paymentCardLabel: this.requiresCard() ? `${this.selectedCard().brand} •••• ${this.selectedCard().last4}` : '',
    };

    const ticketId = Number(this.query().ticketId || 0);
    if (ticketId > 0) {
      this.ticketStore.save({
        plate: this.query().plate,
        ticketId,
        sectorId: Number(this.query().sectorId || 0) || undefined,
        contractId: Number(this.query().cityId || 0) || undefined,
      });
    }

    const navigated = await this.router.navigate(['/app/parking/success'], { queryParams: paymentQuery });
    if (navigated === false) throw new Error('Confirmation navigation cancelled');
    this.loading.set(false);
    this.confirmationPending = false;
  }
}

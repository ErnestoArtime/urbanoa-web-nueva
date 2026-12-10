import { Component, computed, inject, signal } from '@angular/core';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import type { UnparkingQuoteResult } from '../../../core/services/parking-api.service';
import { ParkingSessionService } from '../../../core/services/parking-session.service';
import { TranslationService } from '../../../core/services/translation.service';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { ResultModalComponent } from '../../../shared/components/result-modal/result-modal.component';
import { EuroPipe } from '../../../shared/pipes/euro.pipe';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-unparking-dialog',
  imports: [ResultModalComponent, LoaderComponent, TranslatePipe, EuroPipe],
  template: `
    @if (refund() !== null) {
      <app-result-modal
        type="unpark"
        [title]="'parking.ended' | translate"
        [message]="((refund() ?? 0) > 0 ? 'dashboard.unparkSuccessDetail' : 'dashboard.unparkSuccess') | translate"
        [primaryText]="'common.accept' | translate"
        (primaryAction)="refund.set(null)"
      />
    }
    @if (errorMessage(); as error) {
      <app-result-modal
        type="error"
        [title]="'dashboard.unparkError' | translate"
        [message]="error"
        [primaryText]="'common.accept' | translate"
        (primaryAction)="errorMessage.set(null)"
      />
    }
    @if (pending(); as request) {
      <app-result-modal
        type="confirmation"
        [title]="'dashboard.unpark' | translate"
        [message]="
          (request.quote.refundAmount ?? 0) > 0
            ? ('dashboard.unparkConfirmDetail' | translate: { amount: (request.quote.refundAmount ?? 0 | euro) })
            : ('dashboard.unparkNoRefund' | translate)
        "
        [primaryText]="'common.accept' | translate"
        [secondaryText]="'common.cancel' | translate"
        (primaryAction)="confirm()"
        (secondaryAction)="!submitting() && pending.set(null)"
        [busy]="submitting()"
      />
    }
    <app-loader [visible]="loading()" [message]="'common.loading' | translate" />
  `,
})
export class UnparkingDialogComponent {
  private readonly session = inject(ParkingSessionService);
  private readonly translations = inject(TranslationService);
  protected readonly errorMessage = this.session.unparkError;
  protected readonly pending = signal<{ parkingId: string; quote: UnparkingQuoteResult } | null>(null);
  protected readonly refund = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly submitting = signal(false);
  readonly active = computed(() => this.loading() || !!this.pending() || this.refund() !== null || !!this.errorMessage());

  async open(parkingId: string): Promise<void> {
    if (this.loading() || this.submitting()) return;
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const quote = await this.session.quoteUnparking(parkingId);
      if (quote.success) {
        this.pending.set({ parkingId, quote });
      } else {
        this.errorMessage.set(apiErrorMessage(quote.error, this.translations, {}, 'parking.unparking.quoteError'));
      }
    } finally {
      this.loading.set(false);
    }
  }

  protected async confirm(): Promise<void> {
    const request = this.pending();
    if (!request || this.submitting()) return;
    this.submitting.set(true);
    let next: { parkingId: string; quote: UnparkingQuoteResult } | null = null;
    try {
      if (await this.session.leaveParking(request.parkingId, request.quote)) {
        this.refund.set(request.quote.refundAmount ?? 0);
      } else {
        const refreshed = this.session.refreshedUnparkQuote();
        if (refreshed) next = { parkingId: request.parkingId, quote: refreshed };
      }
    } catch (error) {
      this.errorMessage.set(apiErrorMessage(error, this.translations, {}, 'dashboard.unparkError'));
    } finally {
      this.pending.set(next);
      this.submitting.set(false);
    }
  }
}

import { Component, input, linkedSignal, output } from '@angular/core';
import { ApiErrorPipe } from '../../pipes/api-error.pipe';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { ResultModalComponent } from './result-modal.component';

@Component({
  selector: 'app-ops-error-modal',
  imports: [ApiErrorPipe, TranslatePipe, ResultModalComponent],
  template: `
    @if (!dismissed() && !suspended()) {
      <app-result-modal
        type="error"
        [title]="'ops.fineDetail.errorTitle' | translate"
        [message]="message() ?? (error() | apiError: fallbackKey())"
        [primaryText]="'common.accept' | translate"
        (primaryAction)="dismiss()"
      />
    }
  `,
})
export class OpsErrorModalComponent {
  readonly error = input<unknown>(null);
  readonly fallbackKey = input('errors.server');
  readonly message = input<string>();
  readonly suspended = input(false);
  readonly closed = output<void>();

  protected readonly dismissed = linkedSignal({ source: this.error, computation: () => false });

  protected dismiss(): void {
    this.dismissed.set(true);
    this.closed.emit();
  }
}

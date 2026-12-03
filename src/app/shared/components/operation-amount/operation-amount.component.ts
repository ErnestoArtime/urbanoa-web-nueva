import { Component, computed, input } from '@angular/core';
import { operationTime, type Operation } from '../../models/operation';
import { EuroPipe } from '../../pipes/euro.pipe';

@Component({
  selector: 'app-operation-amount',
  imports: [EuroPipe],
  host: { class: 'operation-price-date' },
  template: `
    <span class="operation-date">{{ operation().date }}</span>
    @if (time(); as timeLabel) {
      <span class="operation-time">{{ timeLabel }}</span>
    }
    <div class="operation-amount-row">
      <span class="operation-amount" [class.operation-amount-credit]="credit()" [class.operation-amount-debit]="!credit()">
        {{ credit() ? '+' : '' }}{{ operation().amount | euro }}
      </span>
      <span class="operation-chevron" aria-hidden="true"></span>
    </div>
  `,
  styleUrl: './operation-amount.component.css',
})
export class OperationAmountComponent {
  readonly operation = input.required<Operation>();
  protected readonly credit = computed(() => this.operation().amount > 0);
  protected readonly time = computed(() => operationTime(this.operation()));
}

import { joinParts } from '../../../shared/utils/join-parts';
import { OperationAmountComponent } from '../../../shared/components/operation-amount/operation-amount.component';
import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { OperationIconComponent } from '../../../shared/components/operation-icon/operation-icon.component';
import { OperationType, OPERATION_TYPE_LABELS } from '../../../shared/models/operation-type';
import { isParkingOperation, isFreeParkingOperation, type Operation } from '../../../shared/models/operation';
import { isAcknowledgedFine } from '../../../core/services/unpaid-fines.service';

@Component({
  selector: 'app-recent-operations-card',
  standalone: true,
  imports: [OperationAmountComponent, RouterLink, TranslatePipe, OperationIconComponent],
  template: `
    <div class="card operation-history-card">
      <p class="card-title">{{ 'dashboard.recentOps' | translate }}</p>
      <ul class="list recent-operations-list">
        @for (op of operations(); track op.id) {
          <a [routerLink]="['/app/operations/detail', op.id]" class="list-item" [class.historic-fine-item]="isHistoricFine(op)">
            <app-operation-icon [type]="op.type" />
            <div class="list-item-content">
              @if (isFinishParking(op)) {
                <div class="list-item-title">{{ 'ops.type.parkingEndRefund' | translate }}</div>
              } @else {
                <div class="list-item-title">
                  {{ isHistoricFine(op) ? ('ops.fineDetail.sanction' | translate) : (OPERATION_TYPE_LABELS[op.type] | translate) }}
                  @if (isHistoricFine(op)) {
                    <span class="historic-fine-badge">{{ 'ops.fineDetail.historic' | translate }}</span>
                  }
                  @if (op.timePeriod === 2) {
                    <span class="badge badge-warning">{{ 'ops.active' | translate }}</span>
                  }
                </div>
              }
              <div class="list-item-subtitle">
                {{ joinParts([op.zone, op.cityName, op.ticketName]) }}
                @if (isFreeParking(op)) {
                  <span> · {{ 'parking.tickets.free' | translate }}</span>
                }
              </div>
              @if (op.plate) {
                <div class="operation-meta">
                  {{ op.plate }}
                  @if (isParking(op) && op.durationLabel) {
                    <span> · {{ op.durationLabel }}</span>
                  }
                </div>
              }
              @if (op.type === OperationType.TOP_UP && op.cardLabel) {
                <div class="operation-meta">{{ op.cardLabel }}</div>
              }
            </div>
            <app-operation-amount [operation]="op" />
          </a>
        }
      </ul>
      <button type="button" class="btn-text view-all-link" (click)="viewAll.emit()">{{ 'dashboard.viewAll' | translate }}</button>
    </div>
  `,
  styleUrl: './recent-operations-card.component.css',
})
export class RecentOperationsCardComponent {
  readonly joinParts = joinParts;
  readonly operations = input.required<Operation[]>();
  readonly viewAll = output<void>();
  readonly OPERATION_TYPE_LABELS = OPERATION_TYPE_LABELS;
  readonly OperationType = OperationType;

  isFinishParking(op: { type: OperationType; plate: string | null }): boolean {
    return op.type === OperationType.REFUND && !!op.plate;
  }

  readonly isParking = isParkingOperation;
  readonly isFreeParking = isFreeParkingOperation;

  isHistoricFine(op: Operation): boolean {
    return isAcknowledgedFine(op);
  }
}

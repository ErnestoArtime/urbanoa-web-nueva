import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { OperationsDetailComponent } from './detail.component';
import { OperationsService } from '../../../core/services/operations.service';
import { CitiesService } from '../../../core/services/cities.service';
import { TranslationService } from '../../../core/services/translation.service';
import { OperationType } from '../../../shared/models/operation-type';
import { Operation } from '../../../shared/models/operation';

describe('OperationsDetailComponent navigation', () => {
  it('does not invent wallet payment when OPS provides no payment information', async () => {
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.PARKING, amount: -5 })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    expect(fixture.componentInstance.paymentMethodLabel()).toBe('—');
  });
  it('does not invent a payment method for top-ups', async () => {
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.TOP_UP })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    expect(fixture.componentInstance.topUpPaymentMethod()).toBe('—');
  });

  it('includes the operation time in balance refunds', async () => {
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.BALANCE_REFUND, operationTime: '18:51' })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    expect(fixture.componentInstance.detailRows()[0].value).toContain('18:51');
  });

  it('renders parking refunds with the same ticket layout as parking operations', async () => {
    operations.update((items) =>
      items.map((op) => ({
        ...op,
        type: OperationType.REFUND,
        startTime: '17:28',
        endTime: '17:38',
        durationLabel: '10 min',
        ticketName: 'ROTACIÓN',
        amount: 1.3,
      })),
    );
    const fixture = TestBed.createComponent(OperationsDetailComponent);

    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.ticket-card')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.refund-detail')).toBeNull();
    expect(fixture.componentInstance.duration()).toBe('10min');
  });
  const params = new BehaviorSubject(convertToParamMap({ id: 'first' }));
  const operations = signal<Operation[]>([]);
  const loadDetail = jasmine.createSpy('loadDetail').and.resolveTo(undefined);

  beforeEach(async () => {
    params.next(convertToParamMap({ id: 'first' }));
    loadDetail.calls.reset();
    operations.set([
      {
        id: 'first',
        type: OperationType.UNPAID_FINES,
        fineStatus: 2,
        timePeriod: 1,
        plate: '1234ABC',
        amount: -30,
        date: '08/09/2026',
        zone: 'Zone',
        latitude: 43,
        longitude: -2,
      },
    ]);
    await TestBed.configureTestingModule({
      imports: [OperationsDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: params } },
        {
          provide: OperationsService,
          useValue: {
            operations,
            loadDetail,
            loadReceipt: () => Promise.resolve(null),
            getOperationById: (id: string) => operations().find((op) => op.id === id),
          },
        },
        {
          provide: CitiesService,
          useValue: { getCities: () => Promise.resolve([]), nameFor: () => '', coordinatesFor: () => ({ latitude: 43, longitude: -2 }) },
        },
        { provide: TranslationService, useValue: { translate: (key: string) => key, currentLang$: () => 'es' } },
      ],
    }).compileComponents();
  });

  it('preserves the recorded location of an unpaid fine moved to history', async () => {
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-location-map')).not.toBeNull();
  });

  it('shows the full fine in history and the payment amount for a paid fine', async () => {
    operations.update((items) => items.map((op) => ({ ...op, amount: -10, fineAmount: 80 })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    const displayedAmount = () => fixture.nativeElement.querySelector('.fine-payment-amount')?.textContent?.trim();
    expect(displayedAmount()).toMatch(/^80,00\s*€$/);

    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.FINE_PAYMENT })));
    await fixture.whenStable();
    expect(displayedAmount()).toMatch(/^10,00\s*€$/);
  });

  it('reloads each selection including returning to the first item', async () => {
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    params.next(convertToParamMap({ id: 'second' }));
    await fixture.whenStable();
    params.next(convertToParamMap({ id: 'first' }));
    await fixture.whenStable();
    expect(loadDetail.calls.allArgs().map((args) => args[0])).toEqual(['first', 'second', 'first']);
  });

  it('keeps the map for paid fines and updates its coordinates', async () => {
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.FINE_PAYMENT })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-location-map')).not.toBeNull();
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.UNPAID_FINES })));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-location-map')).not.toBeNull();
    operations.update((items) => items.map((op) => ({ ...op, latitude: 0, longitude: 0 })));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-location-map')).toBeNull();
  });

  it('does not replace zero fine coordinates with the municipality map', async () => {
    operations.update((items) => items.map((op) => ({ ...op, type: OperationType.FINE_PAYMENT, latitude: 0, longitude: 0 })));
    const fixture = TestBed.createComponent(OperationsDetailComponent);

    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('app-location-map')).toBeNull();
  });
});

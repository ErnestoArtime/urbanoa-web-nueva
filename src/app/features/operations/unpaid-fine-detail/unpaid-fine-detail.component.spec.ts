import { Location } from '@angular/common';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { OpsApiError } from '../../../core/api/ops-api.types';
import { OperationsService } from '../../../core/services/operations.service';
import { FineStatus, UnpaidFine, UnpaidFinesService } from '../../../core/services/unpaid-fines.service';
import { TranslationService } from '../../../core/services/translation.service';
import { WalletService } from '../../../core/services/wallet.service';
import { UnpaidFineDetailComponent } from './unpaid-fine-detail.component';

describe('UnpaidFineDetailComponent', () => {
  beforeEach(() => sessionStorage.clear());
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { preparePaymentRedirect: jasmine.createSpy('preparePaymentRedirect') } }],
    }),
  );
  let fixture: ComponentFixture<UnpaidFineDetailComponent>;
  let translate: jasmine.Spy;
  let otherFines: UnpaidFine[];
  beforeEach(() => (otherFines = []));

  it('locks payment during a delayed response and releases it on failure', async () => {
    let reject!: (error: unknown) => void;
    const request = new Promise<never>((_resolve, fail) => (reject = fail));
    const payFine = jasmine.createSpy('payFine').and.returnValue(request);
    configure(payableFine, { payFine });
    const first = fixture.componentInstance.pay();
    const duplicate = fixture.componentInstance.pay();
    expect(payFine).toHaveBeenCalledTimes(1);
    reject(new Error('network'));
    await first;
    await duplicate;
    expect(fixture.componentInstance.errorMessage()).toBeTruthy();
  });

  const payableFine: UnpaidFine = {
    id: 'fine-1',
    fineNumber: 'FN-2026-001',
    plate: '1234 ABC',
    date: '02/09/2026',
    amount: '30,00 €',
    amountValue: 30,
    status: FineStatus.PAYABLE,
    location: 'ZONA 1 · Z1 ALTA ROTACION',
    contractId: 7,
  };

  const expiredFine: UnpaidFine = {
    ...payableFine,
    status: FineStatus.EXPIRED,
  };

  function routeParamMap(id: string) {
    return new BehaviorSubject(convertToParamMap({ id }));
  }

  function configure(fine: UnpaidFine, service: Partial<UnpaidFinesService>) {
    const wallet = {
      balance: () => 100,
      cards: () => [] as { id: string }[],
      defaultCardId: () => '',
    };
    translate = jasmine.createSpy('translate').and.callFake((key: string, params?: Record<string, unknown>) => {
      if (params && 'message' in params) return `${key}: ${String(params['message'])}`;
      return key;
    });

    TestBed.configureTestingModule({
      imports: [UnpaidFineDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: routeParamMap(fine.id) } },
        {
          provide: OperationsService,
          useValue: { loadDetail: jasmine.createSpy('loadDetail').and.resolveTo(undefined) },
        },
        {
          provide: UnpaidFinesService,
          useValue: {
            getFine: () => fine,
            fines: () => otherFines,
            payFine: service.payFine,
            acknowledgeExpired: service.acknowledgeExpired,
          },
        },
        { provide: WalletService, useValue: wallet },
        { provide: TranslationService, useValue: { translate, currentLang$: () => 'es' } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UnpaidFineDetailComponent);
    fixture.detectChanges();
  }

  it('shows the pay error message including the localized backend error', async () => {
    const backendError = new OpsApiError('backend', 'OPSWebServicesUrbAPI/ConfirmPaymentAPI', 'La tarjeta ha sido rechazada', 200, {
      code: -21,
      type: 2,
      message_ES: 'La tarjeta ha sido rechazada',
    });
    configure(payableFine, { payFine: jasmine.createSpy('payFine').and.resolveTo({ success: false, error: backendError }) });
    await fixture.componentInstance.pay();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).toBe('La tarjeta ha sido rechazada');
  });

  it('shows the fine location map when the API provides valid coordinates', () => {
    configure(
      { ...payableFine, latitude: 43.286409, longitude: -2.176894 },
      { payFine: jasmine.createSpy('payFine').and.resolveTo({ success: false }) },
    );

    expect(fixture.nativeElement.querySelector('app-location-map')).not.toBeNull();
  });

  it('shows a lost payment response as an error and allows another attempt', async () => {
    const transportError = new OpsApiError('transport', 'OPSWebServicesUrbAPI/ConfirmPaymentAPI', 'connection lost');
    configure(payableFine, { payFine: jasmine.createSpy('payFine').and.resolveTo({ success: false, error: transportError }) });
    await fixture.componentInstance.pay();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).not.toBeNull();
    fixture.componentInstance.dismissError();
    await fixture.componentInstance.pay();
    expect(TestBed.inject(UnpaidFinesService).payFine).toHaveBeenCalledTimes(2);
  });

  it('shows the exact generic OPS error and allows another attempt', async () => {
    const error = new OpsApiError('backend', 'ConfirmFinePaymentAPI', 'unused', 200, {
      code: -9,
      type: 2,
      message_ES: 'Error genérico - 1025',
    });
    configure(payableFine, { payFine: jasmine.createSpy('payFine').and.resolveTo({ success: false, error }) });
    await fixture.componentInstance.pay();
    expect(fixture.componentInstance.errorMessage()).toBe('Error genérico - 1025');
    await fixture.componentInstance.pay();
    expect(fixture.componentInstance.errorMessage()).toBe('Error genérico - 1025');
    expect(TestBed.inject(UnpaidFinesService).payFine).toHaveBeenCalledTimes(2);
  });

  it('shows the failure modal when acknowledging an expired fine fails', async () => {
    const backendError = new OpsApiError('backend', 'OPSWebServicesUrbAPI/UpdateFineStatusAPI', 'No se pudo archivar', 200, {
      code: -21,
      type: 2,
      message_ES: 'No se pudo archivar',
    });
    configure(expiredFine, {
      acknowledgeExpired: jasmine.createSpy('acknowledgeExpired').and.resolveTo({ success: false, error: backendError }),
    });
    await fixture.componentInstance.acknowledgeExpired();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).toBe('No se pudo archivar');
  });

  it('shows the acknowledged success modal when the fine is moved to history', async () => {
    configure(expiredFine, { acknowledgeExpired: jasmine.createSpy('acknowledgeExpired').and.resolveTo({ success: true }) });
    await fixture.componentInstance.acknowledgeExpired();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('ops.fineDetail.acknowledgedTitle');
  });

  it('returns to the list without keeping the resolved fine in history', () => {
    otherFines = [{ ...payableFine, id: 'fine-2' }];
    configure(expiredFine, {});
    const location = TestBed.inject(Location);
    spyOn(location, 'getState').and.returnValue({ fromFinesList: true });
    const back = spyOn(location, 'back');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    expect(fixture.componentInstance.hasOtherFines()).toBeTrue();
    fixture.componentInstance.leaveResolvedFine();
    expect(back).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('replaces the detail with operations when no fine is left and it was not opened from the list', () => {
    configure(expiredFine, {});
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    expect(fixture.componentInstance.hasOtherFines()).toBeFalse();
    fixture.componentInstance.leaveResolvedFine();
    expect(navigate).toHaveBeenCalledWith(['/app/operations'], { replaceUrl: true });
  });

  it('replaces the detail with the list when other fines are left and it was not opened from the list', () => {
    otherFines = [{ ...payableFine, id: 'fine-2' }];
    configure(expiredFine, {});
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.leaveResolvedFine();
    expect(navigate).toHaveBeenCalledWith(['/app/operations/unpaid-fines'], { replaceUrl: true });
  });

  it('dismisses the error modal when the close action is triggered', async () => {
    const backendError = new OpsApiError('backend', 'OPSWebServicesUrbAPI/UpdateFineStatusAPI', 'No se pudo archivar', 200, {
      code: -21,
      type: 2,
      message_ES: 'No se pudo archivar',
    });
    configure(expiredFine, {
      acknowledgeExpired: jasmine.createSpy('acknowledgeExpired').and.resolveTo({ success: false, error: backendError }),
    });
    await fixture.componentInstance.acknowledgeExpired();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).not.toBeNull();

    const closeButton = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (button) => (button as HTMLButtonElement).textContent?.trim() === 'common.close',
    ) as HTMLButtonElement | undefined;
    closeButton?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).toBeNull();
  });

  it('updates the selection and amounts when the route or loaded data changes', async () => {
    const params = new BehaviorSubject(convertToParamMap({ id: 'first' }));
    const fines = signal<UnpaidFine[]>([]);
    const loadDetail = jasmine.createSpy('loadDetail').and.resolveTo(undefined);
    await TestBed.configureTestingModule({
      imports: [UnpaidFineDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: params } },
        { provide: OperationsService, useValue: { loadDetail } },
        { provide: UnpaidFinesService, useValue: { getFine: (id: string) => fines().find((fine) => fine.id === id) } },
        { provide: WalletService, useValue: { defaultCardId: () => '', balance: signal(50), cards: signal([]) } },
        { provide: TranslationService, useValue: { translate: (key: string) => key, currentLang$: () => 'es' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(UnpaidFineDetailComponent);
    await fixture.whenStable();
    const fine: UnpaidFine = {
      id: 'first',
      fineNumber: 'first',
      plate: '1234ABC',
      date: '08/09/2026',
      amount: '30,00 €',
      amountValue: 30,
      status: FineStatus.PAYABLE,
      location: 'Zone',
      contractId: 1,
    };
    fines.set([fine, { ...fine, id: 'second', plate: '5678DEF', amountValue: 60 }]);
    await fixture.whenStable();
    expect(fixture.componentInstance.numericAmount()).toBe(30);
    expect(fixture.nativeElement.textContent).toContain('1234ABC');
    params.next(convertToParamMap({ id: 'second' }));
    await fixture.whenStable();
    expect(fixture.componentInstance.numericAmount()).toBe(60);
    expect(fixture.nativeElement.textContent).toContain('5678DEF');
    expect(fixture.nativeElement.textContent).not.toContain('1234ABC');
    expect(fixture.nativeElement.querySelector('app-location-map')).toBeNull();
    expect(loadDetail.calls.allArgs()).toEqual([['first'], ['second']]);
  });
});

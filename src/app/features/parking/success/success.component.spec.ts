import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { OperationsService } from '../../../core/services/operations.service';
import { WalletService } from '../../../core/services/wallet.service';
import { VehicleService } from '../../../core/services/vehicle.service';
import { ParkingSuccessComponent } from './success.component';
import { OperationType } from '../../../shared/models/operation-type';

describe('Parking success authoritative receipt', () => {
  it('uses the confirmed operation dates and values instead of query parameters', async () => {
    const operations = {
      source: signal('remote'),
      load: jasmine.createSpy().and.resolveTo(),
      syncActiveParkingsFromOperations: jasmine.createSpy(),
      operations: signal([
        {
          id: '1-42',
          operationNumber: '42',
          type: OperationType.PARKING,
          plate: 'REAL',
          date: '10/09/2026',
          amount: -2,
          startDate: '10/09/2026',
          endDate: '11/09/2026',
          startTime: '23:30',
          endTime: '01:30',
          sectorColor: '#008800',
        },
      ]),
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ operationId: '42', plate: 'FAKE', amount: '99', mode: 'parking' }) } },
        },
        { provide: OperationsService, useValue: operations },
        { provide: WalletService, useValue: { load: jasmine.createSpy().and.resolveTo() } },
        { provide: VehicleService, useValue: { vehicles: signal([]) } },
      ],
    });
    TestBed.overrideComponent(ParkingSuccessComponent, { set: { template: '' } });
    const fixture = TestBed.createComponent(ParkingSuccessComponent);
    await fixture.componentInstance.ngOnInit();
    expect(fixture.componentInstance.query().plate).toBe('REAL');
    expect(fixture.componentInstance.startDayLabel()).not.toBe('parking.success.today');
    expect(fixture.componentInstance.query().amount).not.toBe('99');
    expect(fixture.componentInstance.sectorColor()).toBe('#008800');
    fixture.componentInstance.now.set(new Date('2026-09-10T21:30:00Z').getTime());
    expect(fixture.componentInstance.countdown()).toBe('02:00:00');
    fixture.componentInstance.now.update((value) => value + 1000);
    expect(fixture.componentInstance.countdown()).toBe('01:59:59');
    fixture.componentInstance.now.set(new Date('2026-09-11T23:00:00Z').getTime());
    expect(fixture.componentInstance.countdown()).toBe('00:00:00');
    fixture.componentInstance.now.set(new Date('2026-09-09T23:00:00Z').getTime());
    expect(fixture.componentInstance.countdown()).toBe('02:00:00');
    operations.operations.set([]);
    await fixture.componentInstance.loadReceipt();
    expect(fixture.componentInstance.receipt()).toBeNull();
    expect(fixture.componentInstance.query().plate).toBe('');
    fixture.destroy();
  }, 10_000);
});

describe('Parking receipt operation classification', () => {
  for (const [mode, type] of [
    ['parking', OperationType.PARKING_EXTENSION],
    ['extension', OperationType.PARKING],
  ] as const) {
    it(`uses the exact confirmed operation even when OPS returns type ${type} for web mode ${mode}`, async () => {
      const operation = {
        id: 'confirmed-42',
        operationNumber: '42',
        type,
        contractId: 1,
        plate: '1234ABC',
        amount: -5,
        date: '26/10/2026',
        zone: 'Sector azul',
        cityName: 'Durango',
        zoneName: 'Zona 3',
        sectorName: 'Sector azul',
      };
      const operations = {
        source: signal('remote'),
        load: jasmine.createSpy().and.resolveTo(),
        operations: signal([operation]),
        syncActiveParkingsFromOperations: jasmine.createSpy(),
      };
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ operationId: '42', cityId: '1', mode }) } },
          },
          { provide: OperationsService, useValue: operations },
          { provide: WalletService, useValue: { load: jasmine.createSpy().and.rejectWith(new Error('Wallet refresh unavailable')) } },
          { provide: VehicleService, useValue: { vehicles: signal([]) } },
        ],
      });
      const component = TestBed.runInInjectionContext(() => new ParkingSuccessComponent());
      await component.loadReceipt();
      expect(component.receipt()).toEqual(operation);
      expect(component.ticketLocationLabel(operation)).toBe('Durango · Zona 3');
      expect(component.ticketLocationLabel({ ...operation, zoneName: '' })).toBe('Durango · Sector azul');
      expect(component.isExtension()).toBe(type === OperationType.PARKING_EXTENSION);
      expect(operations.load).toHaveBeenCalledTimes(1);
      expect(operations.load).toHaveBeenCalledWith(undefined, undefined, undefined, { reuseRecent: true });
    }, 10_000);
  }
});

describe('Parking receipt reference boundaries', () => {
  for (const operationId of ['', '42']) {
    it(`does not use a cached operation from another contract for reference '${operationId}'`, async () => {
      const operations = {
        source: signal('remote'),
        load: jasmine.createSpy().and.resolveTo(),
        operations: signal([{ id: '42', operationNumber: '42', type: OperationType.PARKING, contractId: 3, plate: '1234ABC', amount: -5 }]),
        syncActiveParkingsFromOperations: jasmine.createSpy(),
      };
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ operationId, cityId: '1', mode: 'parking' }) } },
          },
          { provide: OperationsService, useValue: operations },
          { provide: WalletService, useValue: { load: jasmine.createSpy().and.resolveTo() } },
          { provide: VehicleService, useValue: { vehicles: signal([]) } },
        ],
      });
      const component = TestBed.runInInjectionContext(() => new ParkingSuccessComponent());
      await component.loadReceipt();
      expect(component.receipt()).toBeNull();
      expect(component.loadingReceipt()).toBeFalse();
      if (!operationId) expect(operations.load).not.toHaveBeenCalled();
    }, 10_000);
  }
});

describe('Parking confirmation return', () => {
  beforeEach(() => {
    jasmine.clock().install();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: OperationsService, useValue: {} },
        { provide: WalletService, useValue: {} },
        { provide: VehicleService, useValue: {} },
      ],
    });
    TestBed.overrideComponent(ParkingSuccessComponent, { set: { template: '' } });
  });

  afterEach(() => jasmine.clock().uninstall());

  for (const leaveEarly of [false, true]) {
    it(leaveEarly ? 'cancels the return when leaving the receipt' : 'starts 30 seconds after the receipt is visible', () => {
      const fixture = TestBed.createComponent(ParkingSuccessComponent);
      const component = fixture.componentInstance;
      spyOn(component, 'ngOnInit').and.resolveTo();
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      component.loadingReceipt.set(true);
      component.receipt.set({ id: '42', type: OperationType.PARKING, amount: 1, plate: 'TEST', date: '', zone: null });
      fixture.detectChanges();
      jasmine.clock().tick(31_000);
      expect(navigate).not.toHaveBeenCalled();
      component.loadingReceipt.set(false);
      TestBed.tick();
      jasmine.clock().tick(29_999);
      expect(navigate).not.toHaveBeenCalled();
      if (leaveEarly) fixture.destroy();
      jasmine.clock().tick(1);
      if (leaveEarly) expect(navigate).not.toHaveBeenCalled();
      else expect(navigate).toHaveBeenCalledOnceWith(['/app/parking'], { replaceUrl: true });
    });
  }
});

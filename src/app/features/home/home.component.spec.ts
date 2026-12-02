import { UnparkingDialogComponent } from '../parking/unparking-dialog/unparking-dialog.component';
import { NO_ERRORS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RouterLink } from '@angular/router';
import { OpsApiError } from '../../core/api/ops-api.types';
import { DashboardApiService } from '../../core/services/dashboard-api.service';
import { NavigationToCarService } from '../../core/services/navigation-to-car.service';
import { OperationsService, type ActiveParking } from '../../core/services/operations.service';
import { ParkingSessionService } from '../../core/services/parking-session.service';
import { TranslationService } from '../../core/services/translation.service';
import { UserService } from '../../core/services/user.service';
import { VehicleService } from '../../core/services/vehicle.service';
import { WalletService } from '../../core/services/wallet.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { HomeComponent } from './home.component';

describe('HomeComponent parking status progress', () => {
  it('keeps loaded parking cards visible while reporting pending status requests', async () => {
    const activeLoading = signal(true);
    const parking: ActiveParking = {
      id: 'remote-AAA111',
      plate: 'AAA111',
      vehicleId: 'vehicle-1',
      zone: 'Z2 AZUL',
      startTime: '15:19',
      durationLabel: '60 min',
      timeRemaining: '00:30:00',
      endTime: '16:19',
    };

    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
        {
          provide: OperationsService,
          useValue: { activeLoading: activeLoading.asReadonly(), operations: signal([]) },
        },
        {
          provide: ParkingSessionService,
          useValue: { activeParkings: signal([parking]), unparkError: signal(null) },
        },
        {
          provide: UserService,
          useValue: { user: signal({ name: 'Test', surname: 'User', email: 'test@example.com' }) },
        },
        {
          provide: VehicleService,
          useValue: { mainVehicle: signal(undefined) },
        },
        {
          provide: WalletService,
          useValue: {
            balance: signal(0),
            balanceAvailable: signal(false),
            lastError: signal(null),
            responseError: signal(null),
            cards: signal([]),
            mainCard: undefined,
          },
        },
        {
          provide: DashboardApiService,
          useValue: { source: signal<'remote'>('remote'), load: jasmine.createSpy('load').and.resolveTo() },
        },
        { provide: NavigationToCarService, useValue: jasmine.createSpyObj('NavigationToCarService', ['open']) },
      ],
    })
      .overrideComponent(HomeComponent, {
        set: { imports: [TranslatePipe, RouterLink, UnparkingDialogComponent], schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(HomeComponent);
    await fixture.whenStable();

    const progress = fixture.nativeElement.querySelector('.parking-status-progress');
    expect(progress?.querySelector('.sr-only')?.textContent).toContain('dashboard.loadingActiveParkings');
    expect(progress?.querySelector('.parking-status-spinner')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-parking-ticket-card')).not.toBeNull();

    activeLoading.set(false);
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.parking-status-progress')).toBeNull();
  });

  it('uses one dialog for simultaneous load errors and keeps balance retry available', async () => {
    const opsError = (endpoint: string, message: string) =>
      new OpsApiError('backend', endpoint, message, 200, { code: -9, type: 2, message_ES: message });
    const balanceError = signal(opsError('QueryUserCreditAPI', 'Saldo no disponible'));
    const loadWallet = jasmine.createSpy('load').and.callFake(async () => {
      balanceError.set(opsError('QueryUserCreditAPI', 'Error genérico'));
    });
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: TranslationService, useValue: { currentLang$: () => 'es', translate: (key: string) => key } },
        {
          provide: OperationsService,
          useValue: {
            activeLoading: signal(false),
            operations: signal([]),
            responseError: signal(opsError('QueryUserOperationsAPI', 'Operaciones no disponibles')),
          },
        },
        { provide: ParkingSessionService, useValue: { activeParkings: signal([]), unparkError: signal(null) } },
        { provide: UserService, useValue: { user: signal({ name: 'Test', surname: 'User', email: 'test@example.com' }) } },
        { provide: VehicleService, useValue: { vehicles: signal([]), mainVehicle: signal(undefined) } },
        {
          provide: WalletService,
          useValue: {
            balance: signal(0),
            balanceAvailable: signal(false),
            lastError: signal('Saldo no disponible'),
            responseError: balanceError,
            cards: signal([]),
            mainCard: { brand: '', last4: '', expiryDate: '', cardholderName: '' },
            load: loadWallet,
          },
        },
        { provide: DashboardApiService, useValue: { source: signal('remote'), load: jasmine.createSpy().and.resolveTo() } },
        { provide: NavigationToCarService, useValue: jasmine.createSpyObj('NavigationToCarService', ['open']) },
      ],
    });
    const fixture = TestBed.createComponent(HomeComponent);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const dialogs = () => root.querySelectorAll<HTMLElement>('[role="dialog"]');
    expect(dialogs().length).toBe(1);
    expect(dialogs()[0]?.querySelector('.result-message')?.textContent?.trim()).toBe('Operaciones no disponibles\nSaldo no disponible');
    dialogs()[0]?.querySelector('button')?.click();
    await fixture.whenStable();
    expect(dialogs().length).toBe(0);

    root.querySelector<HTMLButtonElement>('app-wallet-summary-card .btn-secondary.btn-sm')?.click();
    await fixture.whenStable();
    expect(loadWallet).toHaveBeenCalledTimes(1);
    expect(dialogs().length).toBe(1);
    expect(dialogs()[0]?.querySelector('.result-message')?.textContent?.trim()).toBe('Error genérico');
  });

  it('orders recent operations of the same day by time, newest first', async () => {
    const op = (id: string, date: string, operationTime: string) => ({ id, date, operationTime, type: 1, amount: 1 });
    const operations = signal([op('a', '10/11/2026', '09:15'), op('c', '11/11/2026', '08:00'), op('b', '10/11/2026', '18:40')]);

    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
        { provide: OperationsService, useValue: { activeLoading: signal(false).asReadonly(), operations } },
        { provide: ParkingSessionService, useValue: { activeParkings: signal([]), unparkError: signal(null) } },
        { provide: UserService, useValue: { user: signal({ name: 'Test', surname: 'User', email: 'test@example.com' }) } },
        { provide: VehicleService, useValue: { mainVehicle: signal(undefined) } },
        {
          provide: WalletService,
          useValue: {
            balance: signal(0),
            balanceAvailable: signal(false),
            lastError: signal(null),
            responseError: signal(null),
            cards: signal([]),
            mainCard: undefined,
          },
        },
        { provide: DashboardApiService, useValue: { source: signal<'remote'>('remote'), load: jasmine.createSpy('load').and.resolveTo() } },
        { provide: NavigationToCarService, useValue: jasmine.createSpyObj('NavigationToCarService', ['open']) },
      ],
    })
      .overrideComponent(HomeComponent, {
        set: { imports: [TranslatePipe, RouterLink, UnparkingDialogComponent], schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(HomeComponent);
    await fixture.whenStable();

    expect(fixture.componentInstance.recentOps().map((item) => item.id)).toEqual(['c', 'b', 'a']);
  });
});

import { OpsApiError } from '../../../core/api/ops-api.types';
import { ApiErrorPipe } from '../../../shared/pipes/api-error.pipe';
import { TranslationService } from '../../../core/services/translation.service';
import { formatEuro } from '../../../core/utils/euro-format';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { OpsApiClient } from '../../../core/api/ops-api-client.service';
import { OpsSessionService } from '../../../core/api/ops-session.service';
import { ParkingSessionService } from '../../../core/services/parking-session.service';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingTimeStepsComponent } from './time-steps.component';

describe('ParkingTimeStepsComponent extension', () => {
  const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['post', 'serverNow']);

  beforeEach(() => {
    api.post.calls.reset();
    api.serverNow.and.returnValue(new Date('2026-09-09T10:00:00Z'));
    api.post.and.resolveTo({
      dateInitial: '120000090926',
      tariffType: 6,
      steps: [
        { time: 30, quantity: 75, datetime: '123000090926' },
        { time: 60, quantity: 150, datetime: '130000090926' },
      ],
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: OpsApiClient, useValue: api },
        { provide: OpsSessionService, useValue: { token: () => 'test-token' } },
        { provide: ParkingSessionService, useValue: { activeParkings: signal([]) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
    });
    TestBed.inject(ParkingFlowStore).startExtension({
      plate: '1234567',
      vehicleId: '1234567',
      zone: 'Z2 AZUL',
      contractId: 3,
      sectorId: 22002,
      tariffId: 4,
    });
  });

  it('loads extension durations without an hourly price and uses the server amounts', async () => {
    const store = TestBed.inject(ParkingFlowStore);
    expect(store.fromStore().tariffPrice).toBe('');
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    await component.ngOnInit();
    expect(api.post).toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/QueryParkingOperationWithTimeStepsAPI',
      jasmine.objectContaining({ contractId: 3, sector: 22002, ticket: 4, plate: '1234567' }),
      { token: 'test-token' },
    );
    expect(component.error()).toBeFalse();
    expect(component.steps().length).toBe(2);
    expect(component.amountFormatted()).toBe(formatEuro(0.75));
    component.changeTime(1);
    expect(component.amountFormatted()).toBe(formatEuro(1.5));
    component.changeTime(-1);
    expect(component.amountFormatted()).toBe(formatEuro(0.75));
    component.onContinue();
    expect(store.vm()).toEqual(
      jasmine.objectContaining({
        mode: 'extension',
        minutes: '30',
        amount: '0.75',
        tariffType: '6',
        startDayLabel: 'ops.today',
        endDayLabel: 'ops.today',
      }),
    );
  });

  it('does not invent a tariff when its identifier is absent', async () => {
    TestBed.inject(ParkingFlowStore).update({ tariffId: '' });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    await component.ngOnInit();
    expect(api.post).not.toHaveBeenCalled();
    expect(component.error()).toBeTrue();
  });

  it('does not query prices or enable continuing for an informational ticket', async () => {
    TestBed.inject(ParkingFlowStore).update({ ticketBehavior: '3' });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());

    await component.ngOnInit();

    expect(api.post).not.toHaveBeenCalled();
    expect(component.invalidTicketBehavior()).toBeTrue();
    expect(component.canContinue()).toBeFalse();
  });

  it('explains that the parking can no longer be extended when no duration remains', async () => {
    api.post.and.resolveTo({ dateInitial: '120000090926', steps: [] });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    await component.ngOnInit();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(component.steps()).toEqual([]);
    expect(component.error()).toBeFalse();
    expect(component.noExtensionAvailable()).toBeTrue();
    expect(component.canContinue()).toBeFalse();
    expect(component.loading()).toBeFalse();
  });

  it('removes a terminal zero-minute step and does not allow continuing', async () => {
    api.post.and.resolveTo({
      dateInitial: '120000090926',
      steps: [{ time: 0, quantity: 0, datetime: '120000090926' }],
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());

    await component.ngOnInit();

    expect(component.steps()).toEqual([]);
    expect(component.noExtensionAvailable()).toBeTrue();
    expect(component.canContinue()).toBeFalse();
  });

  it('identifies an end time on the next calendar day as tomorrow', async () => {
    api.serverNow.and.returnValue(new Date('2026-09-10T18:43:00Z'));
    api.post.and.resolveTo({
      dateInitial: '204300100926',
      tariffType: 6,
      steps: [{ time: 270, quantity: 1070, datetime: '133000110926' }],
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());

    await component.ngOnInit();

    expect(component.endTime()).toBe('13:30');
    expect(component.endDayLabel()).toBe('ops.tomorrow');
  });

  it('uses each server step datetime when the tariff carries remaining minutes to the next opening', async () => {
    api.serverNow.and.returnValue(new Date('2026-09-14T15:23:00Z'));
    api.post.and.resolveTo({
      dateInitial: '172300140926',
      tariffType: 6,
      steps: [
        { time: 155, quantity: 517, datetime: '195800140926' },
        { time: 160, quantity: 533, datetime: '090300150926' },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());

    await component.ngOnInit();

    expect(component.endTime()).toBe('19:58');
    expect(component.endDayLabel()).toBe('ops.today');
    component.changeTime(1);
    expect(component.endTime()).toBe('09:03');
    expect(component.endDayLabel()).toBe('ops.tomorrow');
  });

  it('places the wheel labels at the same steps as the app', async () => {
    api.post.and.resolveTo({
      dateInitial: '120000090926',
      steps: Array.from({ length: 16 }, (_, index) => ({ time: 15 + index * 5, quantity: 0, datetime: '123000090926' })),
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    await component.ngOnInit();
    expect(component.wheelLabels().map((label) => label.text)).toEqual(['20min', '35min', '50min', '1h', '1h 15min', '1h 30min']);
    expect(component.wheelLabels().map((label) => label.angle)).toEqual([60, 120, 180, 240, 300, 360]);
  });

  it('uses today rather than a future ticket start as the day reference', async () => {
    api.serverNow.and.returnValue(new Date('2026-09-10T18:43:00Z'));
    api.post.and.resolveTo({
      dateInitial: '090000110926',
      steps: [{ time: 60, quantity: 150, datetime: '100000110926' }],
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    await component.ngOnInit();
    expect(component.startDayLabel()).toBe('ops.tomorrow');
    expect(component.endDayLabel()).toBe('ops.tomorrow');
  });
});

describe('parking time business rejection', () => {
  it('shows the OPS message in all four languages and prevents continuing', async () => {
    const language = signal<'es' | 'eu' | 'fr' | 'uk'>('es');
    const payload = {
      code: -2,
      type: 1,
      message_ES: 'La matrícula ha consumido la cantidad máxima de tiempo',
      message_EU: 'Matrikulak gehienezko denbora erabili du',
      message_FR: 'La plaque a utilisé le temps maximum',
      message_EN: 'The plate has used the maximum amount of time',
    };
    const error = new OpsApiError('backend', 'QueryParkingOperationWithTimeStepsAPI', payload.message_ES, 200, payload);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: OpsApiClient, useValue: { post: () => Promise.reject(error), serverNow: () => new Date() } },
        { provide: OpsSessionService, useValue: { token: () => 'token' } },
        { provide: ParkingSessionService, useValue: { activeParkings: signal([]) } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({ cityId: '1', sectorId: '60301', ticketId: '4', tariffId: '4', plate: 'PKJ321' }),
            },
          },
        },
        { provide: TranslationService, useValue: { currentLang$: language, translate: (key: string) => key } },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new ParkingTimeStepsComponent());
    const pipe = TestBed.runInInjectionContext(() => new ApiErrorPipe());
    await component.ngOnInit();
    expect(component.requestError()).toBe(error);
    expect(component.loading()).toBeFalse();
    expect(component.canContinue()).toBeFalse();
    expect(component.steps()).toEqual([]);
    for (const [lang, message] of [
      ['es', payload.message_ES],
      ['eu', payload.message_EU],
      ['fr', payload.message_FR],
      ['uk', payload.message_EN],
    ] as const) {
      language.set(lang);
      expect(pipe.transform(component.requestError(), 'parking.timeSteps.loadError')).toBe(message);
    }
    expect(pipe.transform(new TypeError('private network detail'), 'parking.timeSteps.loadError')).toBe('parking.timeSteps.loadError');
  });
});

import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, convertToParamMap, provideRouter } from '@angular/router';
import { canAccessParkingTicketStep } from './parking-flow.guard';
import { ParkingFlowStore } from './parking-flow.store';

describe('parking flow guard', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] }));

  it('keeps the street id from the route query in the flow store', () => {
    const route = {
      queryParamMap: convertToParamMap({
        cityId: '3',
        zoneId: '22',
        sectorId: '22004',
        street: 'Zumalakarregi',
        streetId: '503',
      }),
    } as ActivatedRouteSnapshot;

    const allowed = TestBed.runInInjectionContext(() => canAccessParkingTicketStep(route, {} as never));

    expect(allowed).toBeTrue();
    expect(TestBed.inject(ParkingFlowStore).fromStore().streetId).toBe('503');
  });

  it('preserves the loaded tariff and day labels when a guard restores a partial URL', () => {
    const store = TestBed.inject(ParkingFlowStore);
    const loaded = { tariffType: '4', ticketBehavior: '3', startDayLabel: 'Mon', endDayLabel: 'Tue' };
    store.update(loaded);
    const route = { queryParamMap: convertToParamMap({ cityId: '3', zoneId: '22', sectorId: '22004' }) } as ActivatedRouteSnapshot;
    TestBed.runInInjectionContext(() => canAccessParkingTicketStep(route, {} as never));
    expect(store.vm()).toEqual(jasmine.objectContaining(loaded));
  });
});

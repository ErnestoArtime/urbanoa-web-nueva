import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OpsApiClient } from '../api/ops-api-client.service';
import { OpsApiError } from '../api/ops-api.types';
import { OpsSessionService } from '../api/ops-session.service';
import { VehicleService } from './vehicle.service';

function serviceWith(api: jasmine.SpyObj<OpsApiClient>): VehicleService {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
  return TestBed.inject(VehicleService);
}

describe('VehicleService', () => {
  beforeEach(() => localStorage.clear());

  it('does not repopulate cleared vehicles from a previous account request', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['getOrNull', 'post']);
    let finish!: (value: { plates: { plate: string; favorite: boolean }[] }) => void;
    api.getOrNull.and.returnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const service = serviceWith(api);
    const session = TestBed.inject(OpsSessionService);
    session.setToken('old-token');
    const pending = service.load();
    session.setToken('new-token');
    service.reset();
    finish({ plates: [{ plate: 'OLD', favorite: true }] });
    await pending;
    expect(service.vehicles()).toEqual([]);
    expect(service.source()).toBe('idle');
  });

  it('loads plates using the APK response contract when a token exists', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({ plates: [{ plate: '1234ABC', favorite: true }] });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(api.getOrNull).toHaveBeenCalledWith('OPSWebServicesUrbAPI/QueryUserPlatesAPI', { token: 'token' });
    expect(service.source()).toBe('remote');
    expect(service.vehicles()).toEqual([{ id: '1234ABC', plate: '1234ABC', isDefault: true }]);
  });

  it('exposes the first favorite as the main vehicle while preserving added order as fallback', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({
      plates: [
        { plate: '1111 AAA', favorite: false },
        { plate: '2222 BBB', favorite: true },
        { plate: '3333 CCC', favorite: false },
      ],
    });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(service.mainVehicle()?.plate).toBe('2222 BBB');
  });

  it('shares an in-flight plate request between the wizard layout and the map', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    let resolveRequest!: (value: { plates: { plate: string; favorite: boolean }[] }) => void;
    api.getOrNull.and.returnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    const layoutRequest = service.load();
    const mapRequest = service.load();
    resolveRequest({ plates: [{ plate: '1234ABC', favorite: true }] });
    await Promise.all([layoutRequest, mapRequest]);

    expect(api.getOrNull).toHaveBeenCalledTimes(1);
    expect(service.vehicles()).toEqual([{ id: '1234ABC', plate: '1234ABC', isDefault: true }]);
  });

  it('marks a newly added plate as the only favorite, letting the API demote the previous one', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({
      plates: [
        { plate: '1234 ABC', favorite: true },
        { plate: '5678 XYZ', favorite: false },
      ],
    });
    api.post.and.resolveTo('OK');
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    api.post.calls.reset();

    const result = await service.add({ plate: ' \t9999 x\nyz\u00a0', isDefault: true });

    expect(api.post.calls.argsFor(0)).toEqual([
      'OPSWebServicesUrbAPI/AddUserPlateAPI',
      { plate: '9999XYZ', favorite: 1 },
      { token: 'token' },
    ]);
    expect(api.post.calls.argsFor(1)).toEqual([
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '9999XYZ', favorite: 1 },
      { token: 'token' },
    ]);
    expect(api.post.calls.count()).toBe(2);
    expect(result.source).toBe('remote');
    expect(service.vehicles().find((v) => v.plate === '9999XYZ')?.isDefault).toBeTrue();
    expect(service.hasPlate(' 9999 x yz ')).toBeTrue();
    expect(service.hasPlate('1234abc')).toBeTrue();
    expect(service.vehicles().find((v) => v.plate === '1234 ABC')?.isDefault).toBeFalse();
  });

  it('setDefault is a no-op when the vehicle is already the favorite', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({ plates: [{ plate: '1234 ABC', favorite: true }] });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    const current = service.vehicles().find((v) => v.isDefault);

    const result = await service.setDefault(current!.id);

    expect(api.post).not.toHaveBeenCalled();
    expect(result.success).toBeTrue();
  });

  it('keeps the remaining plates without a favorite when the favorite plate is removed', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({
      plates: [
        { plate: '1234 ABC', favorite: true },
        { plate: '5678 XYZ', favorite: false },
      ],
    });
    api.post.and.resolveTo('OK');
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    api.post.calls.reset();
    const favorite = service.vehicles().find((v) => v.isDefault)!;
    const other = service.vehicles().find((v) => v.id !== favorite.id)!;

    const result = await service.remove(favorite.id);

    expect(api.post).toHaveBeenCalledWith('OPSWebServicesUrbAPI/RemoveUserPlateAPI', { plate: favorite.plate }, { token: 'token' });
    expect(api.post.calls.count()).toBe(1);
    expect(service.vehicles().find((v) => v.id === other.id)?.isDefault).toBeFalse();
    expect(result.success).toBeTrue();
  });

  it('does not promote a new default when the removed plate was not the favorite', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({
      plates: [
        { plate: '1234 ABC', favorite: true },
        { plate: '5678 XYZ', favorite: false },
      ],
    });
    api.post.and.resolveTo('OK');
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    api.post.calls.reset();
    const nonFavorite = service.vehicles().find((v) => !v.isDefault)!;

    await service.remove(nonFavorite.id);

    expect(api.post).toHaveBeenCalledWith('OPSWebServicesUrbAPI/RemoveUserPlateAPI', { plate: nonFavorite.plate }, { token: 'token' });
    expect(api.post.calls.count()).toBe(1);
    expect(service.vehicles().find((v) => v.isDefault)).toBeTruthy();
  });

  it('keeps the remote list without a favorite when none is explicitly marked', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({ plates: [{ plate: '1111 AAA' }, { plate: '2222 BBB' }] });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(api.post).not.toHaveBeenCalled();
    expect(service.vehicles().find((v) => v.plate === '1111 AAA')?.isDefault).toBeFalse();
    expect(service.vehicles().find((v) => v.plate === '2222 BBB')?.isDefault).toBeFalse();
  });

  it('keeps only the first remote favorite', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({
      plates: [
        { plate: '1111 AAA', favorite: true },
        { plate: '2222 BBB', favorite: true },
      ],
    });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(
      service
        .vehicles()
        .filter((vehicle) => vehicle.isDefault)
        .map((vehicle) => vehicle.plate),
    ).toEqual(['1111 AAA']);
  });

  it('treats a successful empty response as a real empty list', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo(null);
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(service.source()).toBe('remote');
    expect(service.lastError()).toBeNull();
    expect(service.vehicles()).toEqual([]);
  });

  it('treats the known QueryUserPlatesAPI HTTP 500-for-empty-account quirk as a real empty list', async () => {
    localStorage.setItem('urbanoa.vehicles', JSON.stringify([{ id: '7777 KKK', plate: '7777 KKK', isDefault: false }]));
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.rejectWith(
      new OpsApiError('http', 'OPSWebServicesUrbAPI/QueryUserPlatesAPI', 'HTTP 500 - {"Message":"Error."}', 500),
    );
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(service.source()).toBe('remote');
    expect(service.lastError()).toBeNull();
    expect(service.vehicles()).toEqual([]);
  });

  it('preserves other plates load failures as errors', async () => {
    localStorage.setItem('urbanoa.vehicles', JSON.stringify([{ id: '7777 KKK', plate: '7777 KKK', isDefault: false }]));
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.rejectWith(new OpsApiError('transport', 'OPSWebServicesUrbAPI/QueryUserPlatesAPI', 'Network error'));
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    await service.load();

    expect(service.source()).toBe('error');
    expect(service.lastError()?.kind).toBe('transport');
    expect(service.vehicles()).toEqual([]);
  });

  it('does not promote a newly added plate when favorite is not explicitly selected', async () => {
    localStorage.setItem('urbanoa.vehicles', JSON.stringify([{ id: '7777 KKK', plate: '7777 KKK', isDefault: false }]));
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.post.and.resolveTo('OK');
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');

    const result = await service.add({ plate: '9999 XYZ', isDefault: false });

    expect(api.post.calls.argsFor(0)).toEqual([
      'OPSWebServicesUrbAPI/AddUserPlateAPI',
      { plate: '9999XYZ', favorite: 0 },
      { token: 'token' },
    ]);
    expect(api.post.calls.count()).toBe(1);
    expect(service.vehicles().find((v) => v.plate === '9999XYZ')?.isDefault).toBeFalse();
    expect(result.source).toBe('remote');
  });

  it('never changes a plate through the vehicle update operation', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({ plates: [{ plate: '5678 XYZ', favorite: false }] });
    api.post.and.resolveTo('OK');
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    api.post.calls.reset();

    const vehicle = service.vehicles()[0];
    const result = await service.update(vehicle.id, { isDefault: true });

    expect(api.post).toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '5678 XYZ', favorite: 1 },
      { token: 'token' },
    );
    expect(api.post).not.toHaveBeenCalledWith('OPSWebServicesUrbAPI/RemoveUserPlateAPI', jasmine.anything(), jasmine.anything());
    expect(api.post).not.toHaveBeenCalledWith('OPSWebServicesUrbAPI/AddUserPlateAPI', jasmine.anything(), jasmine.anything());
    expect(service.vehicles()[0].plate).toBe('5678 XYZ');
    expect(result.success).toBeTrue();
  });

  it('marks a favorite via a single UpdateUserPlateAPI call and refreshes the list from QueryUserPlatesAPI', async () => {
    let plates: { plate: string; favorite: boolean }[] = [
      { plate: '1234 ABC', favorite: true },
      { plate: '5678 XYZ', favorite: false },
    ];
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.callFake(<T>(): Promise<T | null> => Promise.resolve({ plates } as T));
    api.post.and.callFake(<T>(_endpoint: string, body: unknown): Promise<T> => {
      const plateBody = body as { plate?: string; favorite?: number };
      if (plateBody?.plate) {
        plates = plates.map((p) => ({ ...p, favorite: p.plate === plateBody.plate && plateBody.favorite === 1 }));
      }
      return Promise.resolve('OK' as T);
    });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    const nonFavorite = service.vehicles().find((v) => !v.isDefault)!;
    api.post.calls.reset();

    const result = await service.update(nonFavorite.id, { isDefault: true });

    expect(api.post).toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '5678 XYZ', favorite: 1 },
      { token: 'token' },
    );
    expect(api.post).not.toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '1234 ABC', favorite: 0 },
      { token: 'token' },
    );
    expect(api.post.calls.count()).toBe(1);
    expect(api.getOrNull).toHaveBeenCalled();
    expect(result.success).toBeTrue();
    expect(service.vehicles().find((v) => v.plate === '5678 XYZ')?.isDefault).toBeTrue();
    expect(service.vehicles().filter((v) => v.isDefault).length).toBe(1);
  });

  it('persists a favorite toggle from the edit screen (same plate, isForeign) via UpdateUserPlateAPI', async () => {
    let plates: { plate: string; favorite: boolean }[] = [
      { plate: '1234 ABC', favorite: true },
      { plate: '5678 XYZ', favorite: false },
    ];
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.callFake(<T>(): Promise<T | null> => Promise.resolve({ plates } as T));
    api.post.and.callFake(<T>(_endpoint: string, body: unknown): Promise<T> => {
      const plateBody = body as { plate?: string; favorite?: number };
      if (plateBody?.plate) {
        plates = plates.map((p) => ({ ...p, favorite: p.plate === plateBody.plate && plateBody.favorite === 1 }));
      }
      return Promise.resolve('OK' as T);
    });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    const nonFavorite = service.vehicles().find((v) => !v.isDefault)!;
    api.post.calls.reset();

    const result = await service.update(nonFavorite.id, { isDefault: true });

    expect(api.post).toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '5678 XYZ', favorite: 1 },
      { token: 'token' },
    );
    expect(api.post).not.toHaveBeenCalledWith(
      'OPSWebServicesUrbAPI/UpdateUserPlateAPI',
      { plate: '1234 ABC', favorite: 0 },
      { token: 'token' },
    );
    expect(api.post.calls.count()).toBe(1);
    expect(result.success).toBeTrue();
  });

  it('rejects a local-only plate when login is postponed', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    const service = serviceWith(api);

    const result = await service.add({ plate: '9999 XYZ', isDefault: false });

    expect(api.post).not.toHaveBeenCalled();
    expect(result.source).toBe('error');
    expect(service.vehicles()).toEqual([]);
  });

  it('skips the plates request when they were loaded recently and reuse is requested', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'getOrNull', 'post']);
    api.getOrNull.and.resolveTo({ plates: [{ plate: '1234ABC', favorite: true }] });
    const service = serviceWith(api);
    TestBed.inject(OpsSessionService).setToken('token');
    await service.load();
    await service.load({ reuseRecent: true });
    expect(api.getOrNull).toHaveBeenCalledTimes(1);
    await service.load();
    expect(api.getOrNull).toHaveBeenCalledTimes(2);
  });
});

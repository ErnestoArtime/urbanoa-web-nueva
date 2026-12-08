import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OpsApiClient } from '../api/ops-api-client.service';
import { MAP_STRETCHES_STORAGE_PREFIX, MapStretchesService } from './map-stretches.service';

describe('MapStretchesService', () => {
  const key = `${MAP_STRETCHES_STORAGE_PREFIX}3`;
  let api: jasmine.SpyObj<OpsApiClient>;
  let service: MapStretchesService;

  beforeEach(() => {
    localStorage.removeItem(key);
    api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['post']);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
    service = TestBed.inject(MapStretchesService);
  });

  afterEach(() => localStorage.removeItem(key));

  it('stores the zones and asks only for changes to that version, as the APK does', async () => {
    api.post.and.resolveTo({ version: 'v1', data: '<kml/>' });
    expect(await service.load(3)).toBe('<kml/>');
    expect(service.cached(3)).toBe('<kml/>');

    api.post.and.resolveTo({ version: 'v1', data: '' });
    expect(await service.load(3)).toBe('<kml/>');
    expect(api.post.calls.allArgs().map(([, body]) => body)).toEqual([
      { contractId: 3, version: '0' },
      { contractId: 3, version: 'v1' },
    ]);
  });

  it('shares one request between simultaneous callers', async () => {
    api.post.and.resolveTo({ version: 'v1', data: '<kml/>' });
    await Promise.all([service.load(3), service.load(3)]);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('keeps the stored zones when the request fails', async () => {
    localStorage.setItem(key, JSON.stringify({ version: 'v1', data: '<kml/>' }));
    api.post.and.rejectWith(new Error('offline'));
    await expectAsync(service.load(3)).toBeRejected();
    expect(service.cached(3)).toBe('<kml/>');
  });
});

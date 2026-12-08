import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OpsApiClient } from '../api/ops-api-client.service';
import { CITIES_STORAGE_KEY, CitiesService, ParkingMunicipio } from './cities.service';
import { MAP_STRETCHES_STORAGE_PREFIX } from './map-stretches.service';

describe('CitiesService', () => {
  const clearStorage = () => {
    localStorage.removeItem(CITIES_STORAGE_KEY);
    for (const contractId of [1, 3]) localStorage.removeItem(MAP_STRETCHES_STORAGE_PREFIX + contractId);
  };
  beforeEach(clearStorage);
  afterEach(clearStorage);

  it('lists the municipalities before checking their zones, so the map can be drawn', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.resolveTo({ contractlist: [{ contractId: 3, description1: 'Zarautz' }] });
    api.post.and.returnValue(new Promise<never>(() => undefined));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
    const service = TestBed.inject(CitiesService);

    const preview = await service.previewCities();

    expect(preview.map((city) => city.id)).toEqual(['zarautz']);
    expect(service.contractIdFor('zarautz')).toBe(3);
  });

  it('answers with the stored municipalities and refreshes them in the background', async () => {
    localStorage.setItem(CITIES_STORAGE_KEY, JSON.stringify([{ id: 'zarautz', contractId: 3, zones: [{ id: 7, name: 'AZUL' }] }]));
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.returnValue(new Promise<never>(() => undefined));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });

    const preview = await TestBed.inject(CitiesService).previewCities();

    expect(preview.map((city) => city.id)).toEqual(['zarautz']);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('does not cache failed zone loads as municipalities with no parking', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.resolveTo({ contractlist: [{ contractId: 3, description1: 'Zarautz' }] });
    api.post.and.rejectWith(new Error('Connection failed'));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
    const service = TestBed.inject(CitiesService);
    await expectAsync(service.getCities()).toBeRejectedWithError('Connection failed');
    expect(service.cities()).toEqual([]);
    api.post.and.resolveTo({ streetsFulllist: [{ zone: 7, zoneDesc: 'AZUL' }] });
    const recovered = await service.getCities();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(service.selectableCities(recovered.data).length).toBe(1);
  });
  it('does not invent municipality names when the backend omits them', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: {} }] });
    const service = TestBed.inject(CitiesService);
    expect(service.nameFor({ contractId: 3 })).toBe('');
    expect(service.nameFor({ contractId: 1 })).toBe('');
    expect(service.nameFor({ contractId: 3, cityName: '  Nombre recibido  ' })).toBe('Nombre recibido');
    expect(service.nameFor({ contractId: 999 })).toBe('');
  });
  it('maps QueryContractsAPI to the view model', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.resolveTo({
      contractsNumber: '1',
      contractlist: [
        {
          contractId: 3,
          description1: '',
          description2: 'Zarautz',
          address: '',
          email: '',
          imagePath: '',
          longitude: 0,
          latitude: 0,
          phone: '',
          radius: '',
        },
      ],
    });
    api.post.and.resolveTo({ data: '' });
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
    const service = TestBed.inject(CitiesService);

    const result = await service.getCities();

    expect(result.source).toBe('remote');
    expect(result.data[0]).toEqual(jasmine.objectContaining({ id: 'zarautz', nombre: 'Zarautz', contractId: 3 }));
  });

  it('uses map KML zones when the streets endpoint has no zones', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.resolveTo({
      contractsNumber: '1',
      contractlist: [
        {
          contractId: 3,
          description1: 'Zarautz',
          description2: '',
          address: '',
          email: '',
          imagePath: '',
          longitude: 0,
          latitude: 0,
          phone: '',
          radius: '',
        },
      ],
    });
    api.post.withArgs('OPSWebServicesUrbAPI/QueryStreetsAPI', { contractId: 3 }).and.resolveTo({ streetsFulllist: [] });
    api.post.withArgs('OPSWebServicesUrbAPI/QueryMapStretchesAPI', { contractId: 3, version: '0' }).and.resolveTo({
      data: `<kml><Document><Placemark><name>SECTOR 01</name><description>SECTOR 01 AZUL</description><ExtendedData><zoneId>7</zoneId></ExtendedData></Placemark></Document></kml>`,
    });
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });

    const result = await TestBed.inject(CitiesService).getCities();

    expect(result.data[0].zones).toEqual([{ id: 7, name: 'SECTOR 01 AZUL' }]);
    expect(result.data[0].zonas).toBe(1);
  });

  it('only exposes cities with parking information as selectable defaults', async () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    api.get.and.resolveTo({
      contractsNumber: '2',
      contractlist: [
        {
          contractId: 1,
          description1: 'Durango',
          description2: '',
          address: '',
          email: '',
          imagePath: '',
          longitude: 0,
          latitude: 0,
          phone: '',
          radius: '',
        },
        {
          contractId: 3,
          description1: 'Zarautz',
          description2: '',
          address: '',
          email: '',
          imagePath: '',
          longitude: 0,
          latitude: 0,
          phone: '',
          radius: '',
        },
      ],
    });
    api.post.withArgs('OPSWebServicesUrbAPI/QueryStreetsAPI', { contractId: 1 }).and.resolveTo({ streetsFulllist: [] });
    api.post.withArgs('OPSWebServicesUrbAPI/QueryMapStretchesAPI', { contractId: 1, version: '0' }).and.resolveTo({ data: '' });
    api.post.withArgs('OPSWebServicesUrbAPI/QueryStreetsAPI', { contractId: 3 }).and.resolveTo({
      streetsFulllist: [{ zone: 22002, zoneDesc: 'Z2 AZUL' }],
    });
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });
    const service = TestBed.inject(CitiesService);

    const result = await service.getCities();

    expect(service.selectableCities(result.data).map((city) => city.id)).toEqual(['zarautz']);
  });

  it('does not provide coordinates when OPS omits operation coordinates', () => {
    const api = jasmine.createSpyObj<OpsApiClient>('OpsApiClient', ['get', 'post']);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: api }] });

    expect(TestBed.inject(CitiesService).coordinatesFor({ contractId: 3, latitude: 0, longitude: 0 })).toBeNull();
  });
});

describe('CitiesService.cityAt', () => {
  const arrasate = {
    contractId: 61,
    latitude: 43.0659,
    longitude: -2.49,
    bounds: { south: 43.0593, north: 43.069, west: -2.5037, east: -2.482 },
  } as ParkingMunicipio;
  const zarautz = { contractId: 3, latitude: 43.2843, longitude: -2.1699 } as ParkingMunicipio;
  const cityAt = (lat: number, lng: number) =>
    TestBed.runInInjectionContext(() => new CitiesService()).cityAt({ lat, lng }, [arrasate, zarautz])?.contractId;

  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: OpsApiClient, useValue: {} }] }),
  );

  it('picks the municipality whose limits contain the point', () => {
    expect(cityAt(43.06, -2.5)).toBe(61);
  });

  it('falls back to a municipality closer than 2 km', () => {
    expect(cityAt(43.295, -2.17)).toBe(3);
  });

  it('picks none when every municipality is farther than 2 km', () => {
    expect(cityAt(43.31, -1.98)).toBeUndefined();
  });
});

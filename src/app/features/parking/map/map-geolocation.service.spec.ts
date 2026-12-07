import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import { distanceMeters } from '../../../core/utils/distance';
import { FOLLOW_MIN_INTERVAL_MS, MapGeolocationService } from './map-geolocation.service';

describe('MapGeolocationService', () => {
  let service: MapGeolocationService;
  let onPosition: PositionCallback;
  let onError: PositionErrorCallback;
  let watchOptions: PositionOptions | undefined;
  let clearWatch: jasmine.Spy;
  let recordCurrentPosition: jasmine.Spy;

  const position = (lat: number, lng: number, accuracy: number) =>
    ({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp: Date.now() }) as GeolocationPosition;

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2026-12-03T10:00:00Z'));
    spyOn(navigator.geolocation, 'watchPosition').and.callFake((success, error, options) => {
      onPosition = success;
      onError = error!;
      watchOptions = options;
      return 7;
    });
    clearWatch = spyOn(navigator.geolocation, 'clearWatch');
    recordCurrentPosition = jasmine.createSpy('recordCurrentPosition');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        MapGeolocationService,
        {
          provide: LocationSettingsService,
          useValue: { recordCurrentPosition, refreshPermissionState: jasmine.createSpy().and.resolveTo('denied') },
        },
      ],
    });
    service = TestBed.inject(MapGeolocationService);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('asks for a fresh high accuracy fix', () => {
    service.start({ follow: false, refineWindowMs: 6000 });

    expect(watchOptions).toEqual({ enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 });
    expect(service.state()).toBe('locating');
  });

  it('shows a coarse fix at once and stops a one-shot search when accuracy reaches 15 m', () => {
    service.start({ follow: false, refineWindowMs: 6000 });

    onPosition(position(43.28, -2.17, 120));
    expect(service.fix()?.accuracy).toBe(120);
    expect(service.state()).toBe('locating');

    onPosition(position(43.2801, -2.1701, 300));
    expect(service.fix()?.accuracy).toBe(120);

    onPosition(position(43.2802, -2.1702, 12));
    expect(service.fix()?.accuracy).toBe(12);
    expect(service.state()).toBe('located');
    expect(clearWatch).toHaveBeenCalledWith(7);
    expect(recordCurrentPosition).toHaveBeenCalledWith(43.2802, -2.1702);
  });

  it('keeps the best fix when the refine window ends without reaching 15 m', () => {
    service.start({ follow: false, refineWindowMs: 6000 });
    onPosition(position(43.28, -2.17, 40));

    jasmine.clock().tick(6000);

    expect(service.state()).toBe('located');
    expect(service.fix()?.accuracy).toBe(40);
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('reports unavailable when no fix arrives in time', () => {
    service.start({ follow: true, refineWindowMs: 15000 });

    jasmine.clock().tick(15000);

    expect(service.state()).toBe('unavailable');
    expect(service.following()).toBeFalse();
  });

  it('follows the user, ignoring updates that are too close in time or distance', () => {
    service.start({ follow: true, refineWindowMs: 15000 });
    onPosition(position(43.28, -2.17, 10));
    expect(service.state()).toBe('located');
    expect(clearWatch).not.toHaveBeenCalled();

    jasmine.clock().tick(FOLLOW_MIN_INTERVAL_MS - 1);
    onPosition(position(43.2805, -2.17, 10));
    expect(service.fix()?.lat).toBe(43.28);

    jasmine.clock().tick(1);
    onPosition(position(43.28001, -2.17, 10));
    expect(service.fix()?.lat).toBe(43.28);

    onPosition(position(43.2805, -2.17, 10));
    expect(service.fix()?.lat).toBe(43.2805);
  });

  it('stops following when the user moves the map', () => {
    service.start({ follow: true, refineWindowMs: 15000 });
    onPosition(position(43.28, -2.17, 10));

    service.pause();

    expect(service.following()).toBeFalse();
    expect(service.state()).toBe('located');
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('suspends while the page is hidden and resumes following when visible again', () => {
    let visibility: DocumentVisibilityState = 'visible';
    spyOnProperty(document, 'visibilityState').and.callFake(() => visibility);
    service.start({ follow: true, refineWindowMs: 15000 });
    onPosition(position(43.28, -2.17, 10));

    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clearWatch).toHaveBeenCalledWith(7);
    expect(service.following()).toBeFalse();

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(navigator.geolocation.watchPosition).toHaveBeenCalledTimes(2);
    expect(service.following()).toBeTrue();
  });

  it('reports a denied permission and stops watching', () => {
    service.start({ follow: true, refineWindowMs: 15000 });

    onError({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: '' } as GeolocationPositionError);

    expect(service.state()).toBe('denied');
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('measures distances in meters', () => {
    expect(distanceMeters({ lat: 43.28, lng: -2.17 }, { lat: 43.281, lng: -2.17 })).toBeCloseTo(111.2, 0);
  });
});

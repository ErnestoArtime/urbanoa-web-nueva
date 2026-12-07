import { LocationSettingsService } from './location-settings.service';

describe('LocationSettingsService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('is configured once the location permission is granted', () => {
    const service = new LocationSettingsService();
    expect(service.isConfigured()).toBeFalse();

    service.recordCurrentPosition(43, -2);

    expect(service.isConfigured()).toBeTrue();
  });

  it('does not inherit the previous stored authentication identity before login', () => {
    localStorage.setItem('urbanoa.auth.session', JSON.stringify({ user: { id: 'previous-user' } }));
    localStorage.setItem('urbanoa.location-settings.previous-user', JSON.stringify({ useCurrentLocation: true }));
    expect(new LocationSettingsService().settings().useCurrentLocation).toBeFalse();
  });

  it('isolates the location settings per authenticated user', () => {
    const service = new LocationSettingsService();

    service.setUserScope('user-a');
    service.recordCurrentPosition(43, -2);
    service.setUserScope('user-b');
    expect(service.settings().lastLatitude).toBeUndefined();
    service.setUserScope('user-a');

    expect(service.settings().lastLatitude).toBe(43);
  });

  it('discards a geolocation result requested by the previous user', async () => {
    let resolve!: PositionCallback;
    spyOn(navigator.geolocation, 'getCurrentPosition').and.callFake((callback) => {
      resolve = callback;
    });
    const service = new LocationSettingsService();
    service.setUserScope('u1');
    const old = service.requestCurrentLocation();
    service.setUserScope('u2');
    resolve({ coords: { latitude: 43, longitude: -2 }, timestamp: Date.now() } as GeolocationPosition);
    expect((await old).ok).toBeFalse();
    expect(service.settings().lastLatitude).toBeUndefined();
    expect(service.settings().useCurrentLocation).toBeFalse();
  });

  it('forgets the municipality being browsed on another account or after a reset', () => {
    const service = new LocationSettingsService();
    service.setUserScope('browse-user');

    service.browseContract(1);
    expect(service.browsedContractId()).toBe(1);
    service.setUserScope('other-user');
    expect(service.browsedContractId()).toBeUndefined();

    service.browseContract(1);
    service.reset();
    expect(service.browsedContractId()).toBeUndefined();
  });
});

import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { LocalityService } from './locality.service';

describe('LocalityService', () => {
  let service: LocalityService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    service = TestBed.inject(LocalityService);
  });

  it('names the town under a point and asks only once for the same area', async () => {
    const request = spyOn(window, 'fetch').and.resolveTo(new Response(JSON.stringify({ address: { town: 'Eibar' } })));

    expect(await service.nameAt({ lat: 43.18412, lng: -2.47331 }, 'es')).toBe('Eibar');
    expect(await service.nameAt({ lat: 43.18401, lng: -2.47329 }, 'es')).toBe('Eibar');
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.calls.mostRecent().args[0])).toContain('lat=43.184&lon=-2.473');
  });

  it('returns no name when the lookup fails', async () => {
    spyOn(window, 'fetch').and.rejectWith(new Error('offline'));

    expect(await service.nameAt({ lat: 40, lng: -3 }, 'es')).toBeNull();
  });
});

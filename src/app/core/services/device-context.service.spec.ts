import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DeviceContextService } from './device-context.service';

describe('DeviceContextService', () => {
  const setup = (touch: boolean, standalone: boolean, shortSide: number) => {
    spyOn(window, 'matchMedia').and.callFake(
      (query: string) =>
        ({
          matches: query.includes('pointer: coarse') ? touch : query.includes('display-mode') ? standalone : false,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    spyOnProperty(screen, 'width').and.returnValue(shortSide);
    spyOnProperty(screen, 'height').and.returnValue(shortSide * 2);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    return TestBed.inject(DeviceContextService);
  };

  it('treats a mouse driven browser as a desktop', () => {
    const device = setup(false, false, 1080);
    expect(device.kind()).toBe('desktop');
    expect(device.handheld()).toBeFalse();
    expect(device.installedApp()).toBeFalse();
  });

  it('distinguishes phones from tablets by the short side of the screen', () => {
    expect(setup(true, false, 390).kind()).toBe('mobile');
  });

  it('detects a tablet and an installed PWA', () => {
    const device = setup(true, true, 820);
    expect(device.kind()).toBe('tablet');
    expect(device.handheld()).toBeTrue();
    expect(device.installedApp()).toBeTrue();
  });
});

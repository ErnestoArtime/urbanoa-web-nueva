import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DeviceContextService, type DeviceKind } from './device-context.service';
import { type BeforeInstallPromptEvent, PwaInstallService } from './pwa-install.service';

describe('PwaInstallService', () => {
  const DISMISSED_KEY = 'arinpark-install-dismissed';
  let kind: ReturnType<typeof signal<DeviceKind>>;
  let installedApp: ReturnType<typeof signal<boolean>>;

  const setup = (deviceKind: DeviceKind, options: { installed?: boolean; userAgent?: string } = {}) => {
    kind = signal(deviceKind);
    installedApp = signal(options.installed ?? false);
    if (options.userAgent) spyOnProperty(navigator, 'userAgent').and.returnValue(options.userAgent);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: DeviceContextService,
          useValue: { kind, installedApp, handheld: computed(() => kind() !== 'desktop') },
        },
      ],
    });
    return TestBed.inject(PwaInstallService);
  };

  const fireInstallPrompt = (outcome: 'accepted' | 'dismissed' = 'accepted') => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
    const prompt = jasmine.createSpy('prompt').and.resolveTo();
    Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
    window.dispatchEvent(event);
    return { event, prompt };
  };

  beforeEach(() => localStorage.removeItem(DISMISSED_KEY));
  afterEach(() => localStorage.removeItem(DISMISSED_KEY));

  it('offers the native install prompt on a phone and hides it once accepted', async () => {
    const service = setup('mobile');
    expect(service.offer()).toBeNull();

    const { event, prompt } = fireInstallPrompt('accepted');
    expect(event.defaultPrevented).toBeTrue();
    expect(service.offer()).toBe('prompt');

    expect(await service.install()).toBeTrue();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(service.offer()).toBeNull();
  });

  it('offers the prompt on tablets too and keeps it hidden after the user rejects it', async () => {
    const service = setup('tablet');
    fireInstallPrompt('dismissed');
    expect(service.offer()).toBe('prompt');

    expect(await service.install()).toBeFalse();
    expect(service.offer()).toBeNull();
  });

  it('never offers installation on desktop nor intercepts the browser prompt', () => {
    const service = setup('desktop');
    const { event } = fireInstallPrompt();
    expect(event.defaultPrevented).toBeFalse();
    expect(service.offer()).toBeNull();
  });

  it('does not offer installation when the app already runs installed', () => {
    const service = setup('mobile', { installed: true });
    fireInstallPrompt();
    expect(service.offer()).toBeNull();
  });

  it('hides the offer after the appinstalled event', () => {
    const service = setup('mobile');
    fireInstallPrompt();
    window.dispatchEvent(new Event('appinstalled'));
    expect(service.offer()).toBeNull();
  });

  it('shows home screen instructions on iOS, which has no install prompt', () => {
    const service = setup('mobile', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1',
    });
    expect(service.offer()).toBe('ios');
  });

  it('remembers that the user dismissed the offer', () => {
    const service = setup('mobile');
    fireInstallPrompt();
    service.dismiss();
    expect(service.offer()).toBeNull();
    expect(localStorage.getItem(DISMISSED_KEY)).toBe('1');
  });

  it('starts hidden when the offer was dismissed in a previous visit', () => {
    localStorage.setItem(DISMISSED_KEY, '1');
    const service = setup('mobile');
    fireInstallPrompt();
    expect(service.offer()).toBeNull();
  });
});

import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { VersionCheckService } from './version-check.service';

describe('VersionCheckService with service worker', () => {
  let versionUpdates: Subject<VersionEvent>;
  let unrecoverable: Subject<{ type: 'UNRECOVERABLE_STATE'; reason: string }>;
  let swUpdate: jasmine.SpyObj<SwUpdate>;
  let fetchSpy: jasmine.Spy;

  const readyEvent = (hash: string): VersionEvent => ({
    type: 'VERSION_READY',
    currentVersion: { hash: 'current' },
    latestVersion: { hash },
  });

  beforeEach(() => {
    versionUpdates = new Subject();
    unrecoverable = new Subject();
    swUpdate = jasmine.createSpyObj<SwUpdate>('SwUpdate', ['checkForUpdate', 'activateUpdate'], {
      isEnabled: true,
      versionUpdates: versionUpdates.asObservable(),
      unrecoverable: unrecoverable.asObservable(),
    });
    swUpdate.checkForUpdate.and.resolveTo(false);
    swUpdate.activateUpdate.and.resolveTo(true);
    fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response('', { status: 200 }));
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: SwUpdate, useValue: swUpdate }],
    });
  });

  it('uses the service worker instead of polling index.html', () => {
    TestBed.inject(VersionCheckService);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows the update notice once the new version is ready', () => {
    const service = TestBed.inject(VersionCheckService);
    expect(service.updateAvailable()).toBeFalse();

    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'next' } });
    expect(service.updateAvailable()).toBeFalse();

    versionUpdates.next(readyEvent('next'));
    expect(service.updateAvailable()).toBeTrue();
  });

  it('shows the notice again when a newer version is ready after dismissing it', () => {
    const service = TestBed.inject(VersionCheckService);
    versionUpdates.next(readyEvent('next'));
    service.dismiss();
    expect(service.updateAvailable()).toBeFalse();

    versionUpdates.next(readyEvent('later'));
    expect(service.updateAvailable()).toBeTrue();
  });

  it('asks the service worker for updates when the window regains focus', () => {
    TestBed.inject(VersionCheckService);
    window.dispatchEvent(new Event('focus'));
    expect(swUpdate.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('shows the notice when the service worker reaches an unrecoverable state', () => {
    const service = TestBed.inject(VersionCheckService);
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
    expect(service.updateAvailable()).toBeTrue();
  });

  it('activates the ready version before reloading', async () => {
    const service = TestBed.inject(VersionCheckService);
    const reloadSpy = spyOn(service as unknown as { reloadPage(): void }, 'reloadPage');
    versionUpdates.next(readyEvent('next'));

    await service.reload();

    expect(swUpdate.activateUpdate).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('reloads without activating when no version is ready', async () => {
    const service = TestBed.inject(VersionCheckService);
    const reloadSpy = spyOn(service as unknown as { reloadPage(): void }, 'reloadPage');

    await service.reload();

    expect(swUpdate.activateUpdate).not.toHaveBeenCalled();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });
});

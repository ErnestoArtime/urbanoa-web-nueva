import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate, type VersionEvent, type VersionReadyEvent } from '@angular/service-worker';
import { catchError, exhaustMap, filter, from, fromEvent, merge, of, take, timeout, timer } from 'rxjs';
import { fromFetch } from 'rxjs/fetch';

const POLL_INTERVAL_MS = 5 * 60_000;
const CHECK_TIMEOUT_MS = 5_000;
const MAIN_BUNDLE = /^main-[a-z\d]{8,}\.js$/i;
const STYLES_BUNDLE = /^styles-[a-z\d]{8,}\.css$/i;

@Injectable({ providedIn: 'root' })
export class VersionCheckService {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private serviceWorkerVersionReady = false;
  private readonly updateAvailableState = signal(false);
  readonly updateAvailable = this.updateAvailableState.asReadonly();

  constructor() {
    const browser = this.document.defaultView;
    const loadedBuild = this.getBuildId(this.document);
    if (!browser) return;
    if (this.swUpdate?.isEnabled) {
      this.watchServiceWorker(browser, this.swUpdate);
      return;
    }
    if (!loadedBuild || !/^https?:$/.test(browser.location.protocol)) return;

    const indexUrl = new URL('index.html', this.document.baseURI);
    merge(timer(0, POLL_INTERVAL_MS), fromEvent(browser, 'focus'), fromEvent(browser, 'online'))
      .pipe(
        filter(() => browser.navigator.onLine),
        exhaustMap(() =>
          fromFetch(indexUrl.href, {
            cache: 'no-store',
            selector: async (response) => {
              if (!response.ok) return null;
              const index = new DOMParser().parseFromString(await response.text(), 'text/html');
              return this.getBuildId(index);
            },
          }).pipe(
            timeout(CHECK_TIMEOUT_MS),
            catchError(() => of(null)),
          ),
        ),
        filter((build) => build !== null && build !== loadedBuild),
        take(1),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.updateAvailableState.set(true));
  }

  async reload(): Promise<void> {
    if (this.serviceWorkerVersionReady && this.swUpdate?.isEnabled) {
      await this.swUpdate.activateUpdate().catch(() => false);
    }
    this.reloadPage();
  }

  dismiss(): void {
    this.updateAvailableState.set(false);
  }

  private reloadPage(): void {
    this.document.defaultView?.location.reload();
  }

  private watchServiceWorker(browser: Window, swUpdate: SwUpdate): void {
    swUpdate.versionUpdates
      .pipe(
        filter((event: VersionEvent): event is VersionReadyEvent => event.type === 'VERSION_READY'),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.serviceWorkerVersionReady = true;
        this.updateAvailableState.set(true);
      });

    swUpdate.unrecoverable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.updateAvailableState.set(true));

    merge(timer(POLL_INTERVAL_MS, POLL_INTERVAL_MS), fromEvent(browser, 'focus'), fromEvent(browser, 'online'))
      .pipe(
        filter(() => browser.navigator.onLine && !this.serviceWorkerVersionReady),
        exhaustMap(() => from(swUpdate.checkForUpdate()).pipe(catchError(() => of(false)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private getBuildId(index: Document): string | null {
    if (!index.querySelector('app-root')) return null;

    const mainBundle = this.findBundle(index, 'body > script[type="module"][src]', 'src', MAIN_BUNDLE);
    if (!mainBundle) return null;

    const stylesBundle = this.findBundle(index, 'head > link[rel="stylesheet"][href]', 'href', STYLES_BUNDLE);
    return stylesBundle ? `${mainBundle}|${stylesBundle}` : mainBundle;
  }

  private findBundle(index: Document, selector: string, attribute: string, pattern: RegExp): string | undefined {
    return Array.from(index.querySelectorAll(selector), (element) =>
      element.getAttribute(attribute)?.split(/[?#]/, 1)[0].split('/').pop(),
    ).find((filename) => filename !== undefined && pattern.test(filename));
  }
}

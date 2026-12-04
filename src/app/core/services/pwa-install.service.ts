import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { DeviceContextService } from './device-context.service';

export type PwaInstallOffer = 'prompt' | 'ios';

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

const DISMISSED_STORAGE_KEY = 'arinpark-install-dismissed';
const IOS_DEVICE = /iphone|ipad|ipod/i;

@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly device = inject(DeviceContextService);
  private readonly deferredPrompt = signal<BeforeInstallPromptEvent | null>(null);
  private readonly installed = signal(false);
  private readonly dismissed = signal(this.readDismissed());
  private readonly ios = this.detectIos();

  readonly offer = computed<PwaInstallOffer | null>(() => {
    if (!this.device.handheld() || this.device.installedApp() || this.installed() || this.dismissed()) return null;
    if (this.deferredPrompt()) return 'prompt';
    return this.ios ? 'ios' : null;
  });

  constructor() {
    const browser = this.window;
    if (!browser) return;
    const capture = (event: Event) => {
      if (!this.device.handheld()) return;
      event.preventDefault();
      this.deferredPrompt.set(event as BeforeInstallPromptEvent);
    };
    const markInstalled = () => {
      this.installed.set(true);
      this.deferredPrompt.set(null);
    };
    browser.addEventListener('beforeinstallprompt', capture);
    browser.addEventListener('appinstalled', markInstalled);
    inject(DestroyRef).onDestroy(() => {
      browser.removeEventListener('beforeinstallprompt', capture);
      browser.removeEventListener('appinstalled', markInstalled);
    });
  }

  async install(): Promise<boolean> {
    const event = this.deferredPrompt();
    if (!event) return false;
    this.deferredPrompt.set(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === 'accepted') {
        this.installed.set(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  dismiss(): void {
    this.dismissed.set(true);
    try {
      this.window?.localStorage.setItem(DISMISSED_STORAGE_KEY, '1');
    } catch {
      return;
    }
  }

  private readDismissed(): boolean {
    try {
      return this.window?.localStorage.getItem(DISMISSED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private detectIos(): boolean {
    const navigator = this.window?.navigator;
    if (!navigator) return false;
    return IOS_DEVICE.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
}

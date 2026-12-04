import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal, type WritableSignal } from '@angular/core';

export type DeviceKind = 'mobile' | 'tablet' | 'desktop';

const TOUCH_PRIMARY_QUERY = '(pointer: coarse) and (hover: none)';
const STANDALONE_QUERY = '(display-mode: standalone)';
const TABLET_MIN_SHORT_SIDE_PX = 600;

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
  userAgentData?: { mobile?: boolean };
}

@Injectable({ providedIn: 'root' })
export class DeviceContextService {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly touchPrimary = signal(this.matches(TOUCH_PRIMARY_QUERY));
  private readonly standaloneDisplay = signal(this.matches(STANDALONE_QUERY));

  readonly installedApp = computed(
    () => this.standaloneDisplay() || (this.window?.navigator as NavigatorWithStandalone)?.standalone === true,
  );
  readonly kind = computed<DeviceKind>(() => {
    const navigator = this.window?.navigator as NavigatorWithStandalone | undefined;
    if (!this.touchPrimary() && navigator?.userAgentData?.mobile !== true) return 'desktop';
    const shortSide = Math.min(this.window?.screen.width ?? 0, this.window?.screen.height ?? 0);
    return shortSide >= TABLET_MIN_SHORT_SIDE_PX ? 'tablet' : 'mobile';
  });
  readonly handheld = computed(() => this.kind() !== 'desktop');

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.watch(TOUCH_PRIMARY_QUERY, this.touchPrimary, destroyRef);
    this.watch(STANDALONE_QUERY, this.standaloneDisplay, destroyRef);
  }

  private matches(query: string): boolean {
    return this.window?.matchMedia?.(query).matches ?? false;
  }

  private watch(query: string, target: WritableSignal<boolean>, destroyRef: DestroyRef): void {
    const media = this.window?.matchMedia?.(query);
    if (!media) return;
    const update = (event: MediaQueryListEvent) => target.set(event.matches);
    media.addEventListener('change', update);
    destroyRef.onDestroy(() => media.removeEventListener('change', update));
  }
}

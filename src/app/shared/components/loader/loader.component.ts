import { isPlatformBrowser } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, PLATFORM_ID, ViewChild, effect, inject, input, signal } from '@angular/core';
import type { AnimationItem } from 'lottie-web';

interface LottieLibrary {
  loadAnimation: (params: Record<string, unknown>) => AnimationItem;
}

let lottieLibrary: Promise<LottieLibrary> | null = null;
const animationSources = new Map<string, Promise<unknown>>();

function loadLottieLibrary(): Promise<LottieLibrary> {
  lottieLibrary ??= import('lottie-web/build/player/lottie_light').then((module) => {
    const lottie = ((module as unknown as { default?: LottieLibrary }).default ?? module) as LottieLibrary;
    if (!lottie?.loadAnimation) throw new Error('Lottie unavailable');
    return lottie;
  });
  return lottieLibrary;
}

function loadAnimationSource(src: string): Promise<unknown> {
  let source = animationSources.get(src);
  if (!source) {
    source = fetch(src).then((response) => {
      if (!response.ok) throw new Error('Animation asset not found');
      return response.json() as Promise<unknown>;
    });
    animationSources.set(src, source);
    source.catch(() => animationSources.delete(src));
  }
  return source;
}

@Component({
  selector: 'app-loader',
  template: `
    <div
      class="loader-overlay"
      [class.loader-overlay-hidden]="!visible()"
      [attr.aria-hidden]="!visible()"
      [attr.aria-busy]="visible()"
      role="status"
      aria-live="polite"
    >
      <div class="loader-dialog">
        <div class="loader-visual" aria-hidden="true">
          @if (!useApkAnimation() || animationFailed() || !animationReady()) {
            <span class="loader-fallback"></span>
          }
          <div
            class="loader-lottie"
            #lottieHost
            [class.loader-lottie-hidden]="!useApkAnimation() || animationFailed() || !animationReady()"
          ></div>
        </div>
        @if (visible() && message()) {
          <p class="loader-message sr-only">{{ message() }}</p>
        }
      </div>
    </div>
  `,
  styleUrl: './loader.component.css',
})
export class LoaderComponent implements AfterViewInit, OnDestroy {
  @ViewChild('lottieHost', { static: false }) private readonly lottieHost?: ElementRef<HTMLElement>;
  private readonly platformId = inject(PLATFORM_ID);
  private lottieAnimation?: AnimationItem;
  private destroyed = false;
  private started = false;
  private motionPreference?: MediaQueryList;
  private readonly onMotionChange = () => this.updatePlayback();
  readonly animationFailed = signal(false);
  readonly animationReady = signal(false);

  visible = input(false);
  message = input('');
  useApkAnimation = input(true);
  animationSrc = input('/assets/brand/logo_animated.json');
  imageSrc = input<string | null>(null);

  constructor() {
    effect(() => {
      if (!isPlatformBrowser(this.platformId)) return;
      const visible = this.visible();
      this.startWhenVisible(visible);
      this.updatePlayback(visible);
    });
  }

  ngAfterViewInit(): void {
    this.startWhenVisible(this.visible());
  }

  private startWhenVisible(visible: boolean): void {
    if (!isPlatformBrowser(this.platformId) || !visible || this.started) return;
    if (!this.useApkAnimation() || !this.lottieHost) return;
    this.started = true;
    this.motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motionPreference.addEventListener('change', this.onMotionChange);

    const src = this.animationSrc();
    void Promise.all([loadLottieLibrary(), loadAnimationSource(src)])
      .then(([lottie, source]) => {
        if (this.destroyed) return;
        const animationData = structuredClone(source);
        this.tintAnimationData(animationData);
        this.lottieAnimation = lottie.loadAnimation({
          container: this.lottieHost!.nativeElement,
          renderer: 'svg',
          loop: true,
          autoplay: false,
          animationData,
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
          },
        }) as AnimationItem;

        this.lottieAnimation.addEventListener('DOMLoaded', () => {
          if (this.destroyed) return;
          this.lottieAnimation?.setSpeed(0.75);
          this.animationReady.set(true);
          this.updatePlayback();
        });
        this.lottieAnimation.addEventListener('data_failed', () => {
          if (!this.destroyed) this.animationFailed.set(true);
        });
      })
      .catch(() => {
        if (this.destroyed) return;
        this.animationFailed.set(true);
        this.animationReady.set(false);
      });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.motionPreference?.removeEventListener('change', this.onMotionChange);
    this.lottieAnimation?.destroy();
    this.lottieAnimation = undefined;
  }

  private updatePlayback(visible = this.visible()): void {
    if (!this.lottieAnimation || !this.animationReady()) return;
    if (!visible) {
      this.lottieAnimation.pause();
    } else if (this.motionPreference?.matches) {
      // A complete logo remains visible without continuous movement.
      this.lottieAnimation.goToAndStop(this.lottieAnimation.totalFrames - 1, true);
    } else {
      this.lottieAnimation.goToAndPlay(0, true);
    }
  }

  private tintAnimationData(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach((item) => this.tintAnimationData(item));
      return;
    }
    if (!value || typeof value !== 'object') return;

    const node = value as Record<string, unknown>;
    if ((node['ty'] === 'gs' || node['ty'] === 'gf') && node['g'] && typeof node['g'] === 'object') {
      const gradient = node['g'] as { p?: number; k?: { a?: number; k?: unknown } };
      const stops = gradient.k?.k;
      if (gradient.k?.a === 0 && Array.isArray(stops) && typeof gradient.p === 'number') {
        // Fade from the exact logo green into the dialog, rather than overlaying a dark band.
        for (let index = 0; index < gradient.p * 4; index += 4) {
          const opacityIndex = gradient.p * 4 + (index / 4) * 2 + 1;
          const startsAtLogo = stops[opacityIndex] === 1;
          stops[index + 1] = (startsAtLogo ? 40 : 247) / 255;
          stops[index + 2] = (startsAtLogo ? 115 : 248) / 255;
          stops[index + 3] = (startsAtLogo ? 111 : 239) / 255;
          if (opacityIndex < stops.length) stops[opacityIndex] = 1;
        }
      }
    }
    if ((node['ty'] === 'fl' || node['ty'] === 'st') && node['c'] && typeof node['c'] === 'object') {
      const color = node['c'] as Record<string, unknown>;
      color['a'] = 0;
      color['k'] = [40 / 255, 115 / 255, 111 / 255, 1];
    }
    Object.values(node).forEach((child) => this.tintAnimationData(child));
  }
}

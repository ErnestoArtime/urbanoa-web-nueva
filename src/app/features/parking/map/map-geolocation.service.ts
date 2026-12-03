import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import type { MapLocationState } from './map-location-control.component';

export interface GeoFix {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface GeolocationStartOptions {
  follow: boolean;
  refineWindowMs: number;
}

export const MAX_ACCEPTED_ACCURACY_METERS = 15;
export const MAX_FIX_AGE_MS = 3_000;
export const FIX_TIMEOUT_MS = 10_000;
export const FOLLOW_MIN_INTERVAL_MS = 2_500;
export const FOLLOW_MIN_DISTANCE_METERS = 3;
const EARTH_RADIUS_METERS = 6_371_000;

@Injectable()
export class MapGeolocationService {
  private readonly document = inject(DOCUMENT);
  private readonly locationSettings = inject(LocationSettingsService);
  private readonly stateSignal = signal<MapLocationState>('idle');
  private readonly fixSignal = signal<GeoFix | null>(null);
  private readonly followingSignal = signal(false);
  private watchId?: number;
  private refineTimer?: ReturnType<typeof setTimeout>;
  private lastAcceptedAt = 0;
  private resumeOnVisible = false;

  readonly state = this.stateSignal.asReadonly();
  readonly fix = this.fixSignal.asReadonly();
  readonly following = this.followingSignal.asReadonly();

  constructor() {
    const onVisibilityChange = () => (this.document.visibilityState === 'hidden' ? this.suspend() : this.resume());
    this.document.addEventListener('visibilitychange', onVisibilityChange);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisibilityChange);
      this.stop();
    });
  }

  start(options: GeolocationStartOptions): void {
    const geolocation = this.document.defaultView?.navigator.geolocation;
    this.clearWatch();
    this.resumeOnVisible = false;
    if (!geolocation) {
      this.followingSignal.set(false);
      this.stateSignal.set('unavailable');
      return;
    }
    this.lastAcceptedAt = 0;
    this.followingSignal.set(options.follow);
    this.stateSignal.set('locating');
    this.watchId = geolocation.watchPosition(
      (position) => this.handlePosition(position),
      (error) => this.handleError(error),
      { enableHighAccuracy: true, maximumAge: MAX_FIX_AGE_MS, timeout: FIX_TIMEOUT_MS },
    );
    this.refineTimer = setTimeout(() => this.finishRefine(), options.refineWindowMs);
  }

  pause(): void {
    if (this.watchId === undefined) return;
    this.clearWatch();
    this.followingSignal.set(false);
    if (this.stateSignal() === 'locating') this.stateSignal.set(this.fixSignal() ? 'located' : 'idle');
  }

  stop(): void {
    this.clearWatch();
    this.resumeOnVisible = false;
    this.followingSignal.set(false);
  }

  private suspend(): void {
    if (this.watchId === undefined) return;
    const resume = this.followingSignal();
    this.pause();
    this.resumeOnVisible = resume;
  }

  private resume(): void {
    if (!this.resumeOnVisible) return;
    this.start({ follow: true, refineWindowMs: FIX_TIMEOUT_MS });
  }

  private handlePosition(position: GeolocationPosition): void {
    const fix: GeoFix = { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy };
    const previous = this.fixSignal();
    const now = Date.now();
    if (this.stateSignal() === 'locating') {
      if (previous && this.lastAcceptedAt > 0 && fix.accuracy > previous.accuracy) return;
    } else if (
      previous &&
      (now - this.lastAcceptedAt < FOLLOW_MIN_INTERVAL_MS || distanceMeters(previous, fix) < FOLLOW_MIN_DISTANCE_METERS)
    ) {
      return;
    }
    this.lastAcceptedAt = now;
    this.fixSignal.set(fix);
    this.locationSettings.recordCurrentPosition(fix.lat, fix.lng);
    if (this.stateSignal() === 'locating' && fix.accuracy <= MAX_ACCEPTED_ACCURACY_METERS) this.completeRefine();
  }

  private handleError(error: GeolocationPositionError): void {
    if (error.code !== error.PERMISSION_DENIED) return;
    this.stop();
    this.stateSignal.set('denied');
    void this.locationSettings.refreshPermissionState();
  }

  private finishRefine(): void {
    this.refineTimer = undefined;
    if (this.stateSignal() !== 'locating') return;
    if (!this.lastAcceptedAt || !this.fixSignal()) {
      this.stop();
      this.stateSignal.set('unavailable');
      return;
    }
    this.completeRefine();
  }

  private completeRefine(): void {
    this.clearRefineTimer();
    this.stateSignal.set('located');
    if (!this.followingSignal()) this.clearWatch();
  }

  private clearWatch(): void {
    this.clearRefineTimer();
    if (this.watchId === undefined) return;
    this.document.defaultView?.navigator.geolocation?.clearWatch(this.watchId);
    this.watchId = undefined;
  }

  private clearRefineTimer(): void {
    if (this.refineTimer === undefined) return;
    clearTimeout(this.refineTimer);
    this.refineTimer = undefined;
  }
}

export function distanceMeters(from: Pick<GeoFix, 'lat' | 'lng'>, to: Pick<GeoFix, 'lat' | 'lng'>): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = toRadians(to.lat - from.lat);
  const deltaLng = toRadians(to.lng - from.lng);
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

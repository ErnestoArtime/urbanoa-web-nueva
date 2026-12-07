import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import type { GeoPoint } from '../utils/distance';

interface ReverseGeocodeResponse {
  address?: { city?: string; town?: string; village?: string; municipality?: string };
}

@Injectable({ providedIn: 'root' })
export class LocalityService {
  private readonly cache = new Map<string, string | null>();

  async nameAt(point: GeoPoint, language: string): Promise<string | null> {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: point.lat.toFixed(3),
      lon: point.lng.toFixed(3),
      zoom: '10',
      'accept-language': language,
    });
    const url = `${environment.reverseGeocodeUrl}?${params.toString()}`;
    const cached = this.cache.get(url);
    if (cached !== undefined) return cached;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const { address } = (await response.json()) as ReverseGeocodeResponse;
      const name = address?.city || address?.town || address?.village || address?.municipality || null;
      this.cache.set(url, name);
      return name;
    } catch {
      return null;
    }
  }
}

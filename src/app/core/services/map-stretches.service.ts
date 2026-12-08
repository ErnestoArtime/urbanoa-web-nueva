import { inject, Injectable } from '@angular/core';
import { OpsApiClient } from '../api/ops-api-client.service';
import { OPS_ENDPOINTS } from '../api/ops-endpoints';

export const MAP_STRETCHES_STORAGE_PREFIX = 'urbanoa-map-stretches.';

interface StoredStretches {
  version: string;
  data: string;
}

interface MapStretchesApiValue {
  version?: string | null;
  data?: string | null;
}

@Injectable({ providedIn: 'root' })
export class MapStretchesService {
  private readonly api = inject(OpsApiClient);
  private readonly pending = new Map<number, Promise<string>>();

  cached(contractId: number): string {
    return this.read(contractId)?.data ?? '';
  }

  load(contractId: number): Promise<string> {
    const running = this.pending.get(contractId);
    if (running) return running;
    const request = this.request(contractId).finally(() => this.pending.delete(contractId));
    this.pending.set(contractId, request);
    return request;
  }

  private async request(contractId: number): Promise<string> {
    const stored = this.read(contractId);
    const value = await this.api.post<MapStretchesApiValue>(OPS_ENDPOINTS.parking.mapStretches, {
      contractId,
      version: stored?.version ?? '0',
    });
    const data = value.data?.trim();
    if (!data) return stored?.data ?? '';
    this.write(contractId, value.version?.trim(), data);
    return data;
  }

  private read(contractId: number): StoredStretches | null {
    try {
      const stored = JSON.parse(localStorage.getItem(MAP_STRETCHES_STORAGE_PREFIX + contractId) ?? 'null') as StoredStretches | null;
      return stored?.version && stored.data ? stored : null;
    } catch {
      return null;
    }
  }

  private write(contractId: number, version: string | undefined, data: string): void {
    const key = MAP_STRETCHES_STORAGE_PREFIX + contractId;
    try {
      if (version) localStorage.setItem(key, JSON.stringify({ version, data }));
      else localStorage.removeItem(key);
    } catch {
      return;
    }
  }
}

import { inject, Injectable, signal } from '@angular/core';
import type { Municipio } from '../../shared/models/municipio';
import { OpsApiClient } from '../api/ops-api-client.service';
import { DataResult } from '../api/ops-api.types';
import { OPS_ENDPOINTS } from '../api/ops-endpoints';
import { distanceMeters, GeoPoint } from '../utils/distance';
import { MapStretchesService } from './map-stretches.service';

const NEARBY_CITY_METERS = 2_000;
export const CITIES_STORAGE_KEY = 'urbanoa-municipalities';

interface ContractApiItem {
  contractId: number;
  description1: string;
  description2: string;
  address: string;
  email: string;
  imagePath: string;
  longitude: number;
  latitude: number;
  phone: string;
  radius: string;
  bounds?: string | null;
}

interface ContractsApiValue {
  contractsNumber: number | string;
  contractlist: ContractApiItem[];
}

interface StreetsApiValue {
  streetsFulllist?: { zone: number; zoneDesc: string }[] | null;
}

export interface ParkingZoneSummary {
  id: number;
  name: string;
}

export interface CityBounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface ParkingMunicipio extends Municipio {
  bounds?: CityBounds;
  contractId: number;
  description1: string;
  address: string;
  email: string;
  imagePath: string;
  longitude: number;
  latitude: number;
  phone: string;
  radius: string;
  zones: ParkingZoneSummary[];
}

export interface CityCoordinatesInput {
  contractId?: number;
  cityId?: number;
  cityName?: string;
  latitude?: number;
  longitude?: number;
}

@Injectable({ providedIn: 'root' })
export class CitiesService {
  private readonly api = inject(OpsApiClient);
  private readonly stretches = inject(MapStretchesService);
  private readonly state = signal<ParkingMunicipio[]>(this.restore());
  private readonly listed = signal<ParkingMunicipio[]>([]);
  private stale = this.state().length > 0;
  private contractsRequest: Promise<ParkingMunicipio[]> | null = null;
  readonly cities = this.state.asReadonly();
  readonly failedContractIds = signal<number[]>([]);
  private loadPromise: Promise<DataResult<ParkingMunicipio[]>> | null = null;

  async getCities(force = false): Promise<DataResult<ParkingMunicipio[]>> {
    if (!force && this.state().length && !this.failedContractIds().length) {
      if (this.stale) void this.fetchCities().catch(() => undefined);
      return { data: this.state(), source: 'remote' };
    }
    return this.fetchCities();
  }

  previewCities(): Promise<ParkingMunicipio[]> {
    void this.getCities().catch(() => undefined);
    if (this.state().length) return Promise.resolve(this.selectableCities());
    return this.contractsRequest!;
  }

  private fetchCities(): Promise<DataResult<ParkingMunicipio[]>> {
    this.loadPromise ??= this.loadCities().finally(() => (this.loadPromise = null));
    return this.loadPromise;
  }

  private async requestContracts(): Promise<ParkingMunicipio[]> {
    const value = await this.api.get<ContractsApiValue>(OPS_ENDPOINTS.parking.contracts);
    if (!Array.isArray(value.contractlist)) throw new Error('QueryContractsAPI no devolvió contractlist');
    const cities = value.contractlist.map((item) => this.toMunicipio(item));
    this.listed.set(cities);
    return cities;
  }

  private async loadCities(): Promise<DataResult<ParkingMunicipio[]>> {
    this.contractsRequest = this.requestContracts();
    const cities = await this.contractsRequest;
    await new Promise((resolve) => setTimeout(resolve));
    const previous = this.state();
    const results = await Promise.allSettled(
      cities.map(async (city) => {
        const zones = new Map<number, string>();
        let zoneLoadError: unknown;
        try {
          const streets = await this.api.post<StreetsApiValue>(OPS_ENDPOINTS.parking.streets, { contractId: city.contractId });
          for (const street of streets.streetsFulllist ?? []) {
            if (street.zone > 0) zones.set(street.zone, street.zoneDesc || `Zona ${street.zone}`);
          }
        } catch (error) {
          zoneLoadError = error;
          // QueryMapStretchesAPI se usa como respaldo más abajo.
        }

        if (!zones.size) {
          try {
            for (const zone of await this.getZonesFromMap(city.contractId)) {
              zones.set(zone.id, zone.name);
            }
          } catch (error) {
            zoneLoadError = error;
          }
        }

        // An unavailable catalogue must not be cached as a municipality without parking.
        if (!zones.size && zoneLoadError) {
          const known = previous.find((item) => item.contractId === city.contractId);
          if (known) return { ...city, zones: known.zones, zonas: known.zonas };
          throw zoneLoadError;
        }
        const zoneList = [...zones.entries()].map(([id, name]) => ({ id, name }));
        return { ...city, zones: zoneList, zonas: zoneList.length };
      }),
    );
    this.failedContractIds.set(results.flatMap((result, index) => (result.status === 'rejected' ? [cities[index].contractId] : [])));
    const enriched = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    if (!enriched.length && this.failedContractIds().length) {
      const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      throw failure?.reason;
    }
    this.state.set(enriched);
    this.stale = false;
    if (!this.failedContractIds().length) this.persist(enriched);
    return { data: enriched, source: 'remote' };
  }

  contractIdFor(identifier: string): number {
    const numericId = Number(identifier);
    if (Number.isFinite(numericId)) return numericId;
    return this.known().find((city) => city.id === identifier)?.contractId ?? 0;
  }

  knownContractIds(): number[] {
    return [...new Set(this.state().map((city) => city.contractId))];
  }

  nameFor(input: CityCoordinatesInput): string {
    if (input.cityName?.trim()) return input.cityName.trim();
    const city = this.known().find((item) => item.contractId === input.contractId);
    if (city) return city.nombre;
    return '';
  }

  selectableCities(cities: readonly ParkingMunicipio[] = this.state()): ParkingMunicipio[] {
    return cities.filter((city) => city.contractId > 0 && city.zones.length > 0);
  }

  cityAt(point: GeoPoint, cities: readonly ParkingMunicipio[]): ParkingMunicipio | undefined {
    const containing = cities.find(
      ({ bounds }) =>
        bounds && point.lat >= bounds.south && point.lat <= bounds.north && point.lng >= bounds.west && point.lng <= bounds.east,
    );
    if (containing) return containing;
    const [nearest] = cities
      .filter((city) => this.validCoordinates(city.latitude, city.longitude))
      .map((city) => ({ city, distance: distanceMeters(point, { lat: city.latitude, lng: city.longitude }) }))
      .sort((left, right) => left.distance - right.distance);
    return nearest && nearest.distance <= NEARBY_CITY_METERS ? nearest.city : undefined;
  }

  coordinatesFor(input: CityCoordinatesInput): { latitude: number; longitude: number } | null {
    if (this.validCoordinates(input.latitude, input.longitude)) {
      return { latitude: input.latitude!, longitude: input.longitude! };
    }
    const city = this.known().find(
      (item) =>
        item.contractId === input.contractId ||
        item.contractId === input.cityId ||
        (input.cityName ? this.slug(item.nombre) === this.slug(input.cityName) : false),
    );
    if (city && this.validCoordinates(city.latitude, city.longitude)) {
      return { latitude: city.latitude, longitude: city.longitude };
    }
    return null;
  }

  private known(): ParkingMunicipio[] {
    return this.state().length ? this.state() : this.listed();
  }

  private restore(): ParkingMunicipio[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(CITIES_STORAGE_KEY) ?? '[]');
      return Array.isArray(stored) ? stored.filter((city) => city?.contractId > 0 && Array.isArray(city.zones)) : [];
    } catch {
      return [];
    }
  }

  private persist(cities: ParkingMunicipio[]): void {
    try {
      localStorage.setItem(CITIES_STORAGE_KEY, JSON.stringify(cities));
    } catch {
      return;
    }
  }

  private toMunicipio(item: ContractApiItem): ParkingMunicipio {
    const name = item.description1 || item.description2;
    const id = this.slug(name);
    return {
      id,
      nombre: name,
      provincia: '',
      zonas: 0,
      imagen: `${id}.webp`,
      contractId: item.contractId,
      description1: item.description1 ?? '',
      address: item.address ?? '',
      email: item.email ?? '',
      imagePath: item.imagePath ? `https://arinpark.eus/Arinpark/images/${item.imagePath}` : '',
      longitude: item.longitude ?? 0,
      latitude: item.latitude ?? 0,
      phone: item.phone ?? '',
      radius: item.radius ?? '',
      bounds: this.parseBounds(item.bounds),
      zones: [],
    };
  }

  private parseBounds(value?: string | null): CityBounds | undefined {
    const points = (value ?? '')
      .split(';')
      .map((point) => point.split(',').map(Number))
      .filter(([lat, lng]) => this.validCoordinates(lat, lng));
    if (points.length < 2) return undefined;
    const latitudes = points.map(([lat]) => lat);
    const longitudes = points.map(([, lng]) => lng);
    return {
      south: Math.min(...latitudes),
      north: Math.max(...latitudes),
      west: Math.min(...longitudes),
      east: Math.max(...longitudes),
    };
  }

  private async getZonesFromMap(contractId: number): Promise<ParkingZoneSummary[]> {
    const kml = await this.stretches.load(contractId);
    if (!kml) return [];

    const xml = new DOMParser().parseFromString(kml, 'application/xml');
    const zones = new Map<number, string>();
    for (const placemark of Array.from(xml.getElementsByTagName('Placemark'))) {
      const zoneId = Number(placemark.querySelector('ExtendedData zoneId')?.textContent?.trim()) || 0;
      if (zoneId <= 0) continue;
      const name =
        placemark.getElementsByTagName('description')[0]?.textContent?.trim() ||
        placemark.getElementsByTagName('name')[0]?.textContent?.trim() ||
        `Zona ${zoneId}`;
      zones.set(zoneId, name);
    }
    return [...zones.entries()].map(([id, name]) => ({ id, name }));
  }

  private slug(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  private validCoordinates(latitude?: number, longitude?: number): boolean {
    return (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude!) <= 90 &&
      Math.abs(longitude!) <= 180 &&
      (latitude !== 0 || longitude !== 0)
    );
  }
}

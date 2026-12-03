import { Injectable, signal } from '@angular/core';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { ParkingFlowQuery } from './parking-flow.model';
import type { ParkingTimeStep, ParkingPaymentSummary } from './models/parking-time-step.model';

export interface ExtensionParkingContext {
  plate: string;
  vehicleId: string;
  zone: string;
  zoneName?: string;
  sectorName?: string;
  contractId?: number;
  cityName?: string;
  tariffId?: number;
  sectorId?: number;
  sectorColor?: string;
  street?: string;
  latitude?: number;
  longitude?: number;
  /** Base operation id of the chain (APK opBaseId), sent as confirm reference. */
  opBaseId?: string;
}

export interface ParkingFlowState {
  city: string;
  cityId: string;
  cityName: string;
  plate: string;
  vehicleId: string;
  zoneId: string;
  zoneName: string;
  sectorId: string;
  sectorName: string;
  sectorColor: string;
  street: string;
  streetId: string;
  ticketId: string;
  ticketName: string;
  ticketBehavior: string;
  latitude: string;
  longitude: string;
  tariffId: string;
  tariffType: string;
  tariffName: string;
  tariffPrice: string;
  duration: string;
  minutes: string;
  amount: string;
  startTime: string;
  startDayLabel: string;
  endTime: string;
  endDayLabel: string;
  mode: 'parking' | 'extension';
  opBaseId: string;
  selectedStep: ParkingTimeStep | null;
  paymentSummary: ParkingPaymentSummary | null;
}

// Route guards restore the selection while preserving the loaded tariff and day labels.
export function parkingSelectionFromParams(params: ParamMap): Partial<ParkingFlowState> {
  return {
    city: params.get('city') ?? '',
    cityId: params.get('cityId') ?? '',
    cityName: params.get('cityName') ?? '',
    plate: params.get('plate') ?? '',
    vehicleId: params.get('vehicleId') ?? '',
    zoneId: params.get('zoneId') ?? '',
    zoneName: params.get('zone') ?? '',
    sectorColor: params.get('sectorColor') ?? '',
    street: params.get('street') ?? '',
    streetId: params.get('streetId') ?? '',
    sectorId: params.get('sectorId') ?? '',
    sectorName: params.get('sector') ?? '',
    ticketId: params.get('ticketId') ?? '',
    ticketName: params.get('ticketName') ?? '',
    latitude: params.get('latitude') ?? '',
    longitude: params.get('longitude') ?? '',
    tariffId: params.get('tariffId') ?? '',
    tariffName: params.get('tariff') ?? '',
    tariffPrice: params.get('tariffPrice') ?? '',
    duration: params.get('duration') ?? '',
    minutes: params.get('minutes') ?? '',
    amount: params.get('amount') ?? '',
    startTime: params.get('startTime') ?? '',
    endTime: params.get('endTime') ?? '',
    mode: params.get('mode') === 'extension' ? 'extension' : 'parking',
    opBaseId: params.get('opBaseId') ?? '',
  };
}

@Injectable({ providedIn: 'root' })
export class ParkingFlowStore {
  private readonly state = signal<Partial<ParkingFlowState>>({});
  readonly vm = this.state.asReadonly();

  update(partial: Partial<ParkingFlowState>): void {
    this.state.update((s) => ({ ...s, ...partial }));
  }

  selectVehicle(vehicleId: string, plate: string): boolean {
    const current = this.state();
    if (current.vehicleId === vehicleId && current.plate === plate) return false;

    this.state.set({
      ...current,
      vehicleId,
      plate,
      ticketId: undefined,
      ticketName: undefined,
      tariffId: undefined,
      tariffType: undefined,
      tariffName: undefined,
      tariffPrice: undefined,
      duration: undefined,
      minutes: undefined,
      amount: undefined,
      startTime: undefined,
      startDayLabel: undefined,
      endTime: undefined,
      endDayLabel: undefined,
      mode: 'parking',
      opBaseId: undefined,
      ticketBehavior: undefined,
      selectedStep: undefined,
      paymentSummary: undefined,
    });
    return true;
  }

  startNewParking(vehicleId: string, plate: string): void {
    this.state.set({ vehicleId, plate, mode: 'parking' });
  }

  reset(): void {
    this.state.set({});
  }

  startExtension(parking: ExtensionParkingContext): boolean {
    if (!parking.plate || !parking.contractId || !parking.tariffId || !parking.sectorId) return false;

    this.state.set({
      cityId: String(parking.contractId),
      cityName: parking.cityName ?? '',
      plate: parking.plate,
      vehicleId: parking.vehicleId,
      zoneId: String(parking.sectorId),
      zoneName: parking.zoneName ?? (parking.sectorName ? '' : parking.zone),
      sectorId: String(parking.sectorId),
      sectorName: parking.sectorName ?? (parking.zoneName ? '' : parking.zone),
      sectorColor: parking.sectorColor ?? '',
      street: parking.street ?? '',
      ticketId: String(parking.tariffId),
      tariffId: String(parking.tariffId),
      latitude: parking.latitude == null ? '' : String(parking.latitude),
      longitude: parking.longitude == null ? '' : String(parking.longitude),
      opBaseId: parking.opBaseId ?? '',
      mode: 'extension',
    });
    return true;
  }

  hasLocationData(): boolean {
    const s = this.state();
    return !!s.cityId && !!s.zoneId && !!s.sectorId;
  }

  hasTicketData(): boolean {
    const s = this.state();
    return !!s.plate && !!s.tariffId;
  }

  hasTimeStepData(): boolean {
    const s = this.state();
    return !!s.minutes && !!s.amount;
  }

  canConfirm(): boolean {
    const s = this.state();
    return !!s.cityId && !!s.plate && !!s.zoneId && !!s.sectorId && !!s.tariffId && !!s.tariffType && !!s.minutes && !!s.amount;
  }

  hasMinimumParkingData(): boolean {
    return this.hasLocationData() || this.hasTicketData();
  }

  fromStore(): ParkingFlowQuery {
    const s = this.state();
    return {
      city: s.city ?? '',
      cityName: s.cityName ?? '',
      cityId: s.cityId ?? '',
      plate: s.plate ?? '',
      vehicleId: s.vehicleId ?? '',
      zoneId: s.zoneId ?? '',
      zone: s.zoneName ?? '',
      street: s.street ?? '',
      streetId: s.streetId ?? '',
      sector: s.sectorName ?? s.street ?? '',
      sectorColor: s.sectorColor ?? '',
      sectorId: s.sectorId ?? s.zoneId ?? '',
      ticketId: s.ticketId ?? '',
      ticketBehavior: s.ticketBehavior ?? '',
      latitude: s.latitude ?? '',
      longitude: s.longitude ?? '',
      tariffId: s.tariffId ?? '',
      tariffType: s.tariffType ?? '',
      tariff: s.tariffName ?? '',
      tariffPrice: s.tariffPrice ?? '',
      duration: s.duration ?? '',
      minutes: s.minutes ?? '',
      amount: s.amount ?? '',
      startTime: s.startTime ?? '',
      startDayLabel: s.startDayLabel ?? '',
      endTime: s.endTime ?? '',
      endDayLabel: s.endDayLabel ?? '',
      mode: s.mode ?? 'parking',
      opBaseId: s.opBaseId ?? '',
    };
  }

  clear(): void {
    this.reset();
  }

  fromQueryParams(route: ActivatedRoute): void {
    const params = route.snapshot.queryParamMap;
    this.update({
      ...parkingSelectionFromParams(params),
      ticketBehavior: params.get('ticketBehavior') ?? '',
      tariffType: params.get('tariffType') ?? '',
      startDayLabel: params.get('startDayLabel') ?? '',
      endDayLabel: params.get('endDayLabel') ?? '',
    });
  }

  toQueryParams(): Record<string, string> {
    const s = this.state();
    const result: Record<string, string> = {};
    if (s.city) result['city'] = s.city;
    if (s.cityId) result['cityId'] = s.cityId;
    if (s.cityName) result['cityName'] = s.cityName;
    if (s.plate) result['plate'] = s.plate;
    if (s.vehicleId) result['vehicleId'] = s.vehicleId;
    if (s.zoneId) result['zoneId'] = s.zoneId;
    if (s.zoneName) result['zone'] = s.zoneName;
    if (s.sectorColor) result['sectorColor'] = s.sectorColor;
    if (s.street) result['street'] = s.street;
    if (s.streetId) result['streetId'] = s.streetId;
    if (s.sectorId) result['sectorId'] = s.sectorId;
    if (s.sectorName) result['sector'] = s.sectorName;
    if (s.ticketId) result['ticketId'] = s.ticketId;
    if (s.ticketName) result['ticketName'] = s.ticketName;
    if (s.ticketBehavior) result['ticketBehavior'] = s.ticketBehavior;
    if (s.latitude) result['latitude'] = s.latitude;
    if (s.longitude) result['longitude'] = s.longitude;
    if (s.tariffId) result['tariffId'] = s.tariffId;
    if (s.tariffType) result['tariffType'] = s.tariffType;
    if (s.tariffName) result['tariff'] = s.tariffName;
    if (s.tariffPrice) result['tariffPrice'] = s.tariffPrice;
    if (s.duration) result['duration'] = s.duration;
    if (s.minutes) result['minutes'] = s.minutes;
    if (s.amount) result['amount'] = s.amount;
    if (s.startTime) result['startTime'] = s.startTime;
    if (s.startDayLabel) result['startDayLabel'] = s.startDayLabel;
    if (s.endTime) result['endTime'] = s.endTime;
    if (s.endDayLabel) result['endDayLabel'] = s.endDayLabel;
    if (s.mode) result['mode'] = s.mode;
    if (s.opBaseId) result['opBaseId'] = s.opBaseId;
    return result;
  }
}

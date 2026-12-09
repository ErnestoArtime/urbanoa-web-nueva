import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { OperationType } from '../../shared/models/operation-type';
import { operationTime, type Operation } from '../../shared/models/operation';
import { OPS_ENDPOINTS } from '../api/ops-endpoints';
import { OpsApiClient } from '../api/ops-api-client.service';
import { OpsApiError } from '../api/ops-api.types';
import { OpsSessionService } from '../api/ops-session.service';
import {
  calendarRelativeDayLabel,
  formatLocalCalendarDate,
  formatOpsCalendarDate,
  formatOpsDate,
  formatOpsTime,
  parseOpsDate,
} from '../utils/ops-date';
import { formatParkingDuration } from '../utils/parking-duration';

const ENDED_PARKINGS_SESSION_KEY = 'urbanoa.operations.ended';
const ENDED_PARKING_TTL_MS = 60 * 60 * 1000;
const OPERATIONS_READ_REUSE_MS = 30_000;

interface OperationResponseDto {
  contractId?: number;
  contractName?: string | null;
  operationNumber?: number | string | null;
  operationType: number;
  paymentAmount?: number | null;
  paymentMethod?: number;
  opDate: string;
  plate?: string | null;
  zoneDesc?: string | null;
  sectorDesc?: string | null;
  parkingStartDate?: string | null;
  parkingEndDate?: string | null;
  duration?: number;
  parkingDuration?: number;
  opBaseId?: number | string | null;
  idPaymentMethod1?: number;
  descPaymentMethod1?: string;
  amountPaymentMethod1?: number;
  idPaymentMethod2?: number | null;
  descPaymentMethod2?: string | null;
  amountPaymentMethod2?: number | null;
  newBalance?: number | null;
  zoneId?: number;
  sectorId?: number;
  sectorColor?: string | null;
  cityId?: number;
  cityName?: string | null;
  fineNumber?: string | null;
  fineProcessingDate?: string | null;
  farticle?: string | null;
  fineArticle?: string | null;
  fcolor?: string | null;
  fmake?: string | null;
  fineStatus?: number | null;
  fstreet?: string | null;
  fineStreet?: string | null;
  fstrnum?: string | null;
  fineStreetNumber?: string | null;
  fineValidDate?: string | null;
  fineAmount?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  timePeriod?: number | null;
  refundable?: number | string | null;
  extension?: number | string | null;
  ticketId?: number | null;
  ticketDesc?: string | null;
  pstreet?: string | null;
}

export interface ActiveParking {
  id: string;
  plate: string;
  vehicleId: string;
  cityName?: string;
  zone: string;
  zoneName?: string;
  sectorName?: string;
  amount?: number;
  startTime: string;
  startDayLabel?: string;
  durationLabel: string;
  timeRemaining: string;
  /** Absolute instant when the local countdown may begin. */
  countdownStartsAt?: number;
  endTime: string;
  endDayLabel?: string;
  latitude?: number;
  longitude?: number;
  street?: string;
  operationId?: string;
  paymentBreakdown?: Operation['paymentBreakdown'];
  cardId?: string;
  cardLabel?: string;
  contractId?: number;
  tariffId?: number;
  sectorId?: number;
  sectorColor?: string;
  operationDate?: string;
  /** Base operation id of the chain (APK opBaseId): links extensions to the first parking. */
  opBaseId?: string;
  /** Mirrors the APK parking-status `extension` flag. */
  canExtend?: boolean;
  extension?: 0 | 1 | 2;
  /** Backend unpark option: only value 2 grants permission to unpark. */
  refundable?: 0 | 1 | 2;
}

const DEFAULT_OPERATION_TYPES = [1, 2, 3, 4, 5, 7, 101, 102, 103, 104];

@Injectable({ providedIn: 'root' })
export class OperationsService {
  private readonly api = inject(OpsApiClient);
  private readonly session = inject(OpsSessionService);
  private readonly _operations = signal<Operation[]>([]);
  private readonly _activeParkings = signal<ActiveParking[]>([]);
  private readonly _historyOperations = signal<Operation[] | null>(null);
  private readonly _historyStatus = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly _historyError = signal<unknown>(null);
  private readonly _activeLoading = signal(false);
  private readonly locallyEndedOperationIds = this.readLocallyEndedOperationIds();
  private readonly paidFineKeys = new Set<string>(this.readPaidFineKeys());
  private readonly operationsLoadsInFlight = new Map<string, Promise<void>>();
  private activeLoadingRequests = 0;
  private lastLoadParameters: [string?, string?, number[]?] = [];
  private generation = 0;
  private historyRange: { from: string; to: string } | null = null;
  private historyInFlight: { key: string; promise: Promise<void> } | null = null;
  private historyRevision = 0;
  private requestedLoadKey: string | null = null;
  private lastSuccessfulLoad: { key: string; at: number } | null = null;

  constructor() {
    const unsubscribe = this.session.onChange?.(() => this.reset());
    inject(DestroyRef).onDestroy(() => unsubscribe?.());
  }

  reset(): void {
    this.generation++;
    this.historyRevision++;
    this.historyRange = null;
    this.historyInFlight = null;
    this._historyOperations.set(null);
    this._historyStatus.set('idle');
    this._historyError.set(null);
    this.requestedLoadKey = null;
    this.lastSuccessfulLoad = null;
    this._operations.set([]);
    this._activeParkings.set([]);
    this.operationsLoadsInFlight.clear();
    this.locallyEndedOperationIds.clear();
    this.paidFineKeys.clear();
    try {
      sessionStorage.removeItem(ENDED_PARKINGS_SESSION_KEY);
      sessionStorage.removeItem('urbanoa.operations.paid-fines');
    } catch {
      /* Storage may be unavailable. */
    }
    this.lastLoadParameters = [];
    this.activeLoadingRequests = 0;
    this._activeLoading.set(false);
    this.loading.set(false);
    this.source.set('idle');
    this.activeSource.set('idle');
    this.lastError.set(null);
    this.responseError.set(null);
  }

  readonly operations = this._operations.asReadonly();
  readonly historyOperations = this._historyOperations.asReadonly();
  readonly historyStatus = this._historyStatus.asReadonly();
  readonly historyError = this._historyError.asReadonly();
  readonly activeParkings = this._activeParkings.asReadonly();
  readonly activeParkingsCount = computed(() => this._activeParkings().length);
  readonly hasActiveParkings = computed(() => this._activeParkings().length > 0);
  readonly activeParkingOperations = computed(() =>
    this._operations().filter(
      (operation) =>
        operation.timePeriod === 2 && (operation.type === OperationType.PARKING || operation.type === OperationType.PARKING_EXTENSION),
    ),
  );
  readonly hasActiveParkingOperations = computed(() => this.activeParkingOperations().length > 0);
  readonly operationsBadgeCount = computed(
    () =>
      // APK GetLiveOperationsSizeUseCase counts each non-past operation,
      // including extensions and future parking, without grouping by vehicle.
      this._operations().filter(
        (operation) =>
          ((operation.type === OperationType.PARKING || operation.type === OperationType.PARKING_EXTENSION) &&
            (operation.timePeriod === 2 || operation.timePeriod === 3)) ||
          (operation.type === OperationType.UNPAID_FINES && operation.fineStatus === 1),
      ).length,
  );
  readonly activeLoading = this._activeLoading.asReadonly();
  readonly source = signal<'idle' | 'remote' | 'error'>('idle');
  readonly activeSource = signal<'idle' | 'remote' | 'error'>('idle');
  readonly loading = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly responseError = signal<unknown>(null);

  private syncedVehicles: readonly { id: string; plate: string }[] = [];

  load(
    dateStart?: string,
    dateEnd?: string,
    operationTypeList = DEFAULT_OPERATION_TYPES,
    options: { reuseRecent?: boolean } = {},
  ): Promise<void> {
    operationTypeList = [...new Set(operationTypeList)].sort((a, b) => a - b);
    this.lastLoadParameters = [dateStart, dateEnd, operationTypeList];
    const year = new Date().getFullYear();
    const effectiveStart = dateStart ?? `${year}-01-01`;
    const effectiveEnd = dateEnd ?? `${year}-12-31`;
    const requestKey = JSON.stringify([effectiveStart, effectiveEnd, operationTypeList]);
    this.requestedLoadKey = requestKey;
    const inFlight = this.operationsLoadsInFlight.get(requestKey);
    if (inFlight) return inFlight;

    const age = Date.now() - (this.lastSuccessfulLoad?.at ?? 0);
    if (
      options.reuseRecent &&
      this.source() === 'remote' &&
      !this.loading() &&
      this.lastSuccessfulLoad?.key === requestKey &&
      age >= 0 &&
      age < OPERATIONS_READ_REUSE_MS
    )
      return Promise.resolve();

    const request = this.loadRemote(effectiveStart, effectiveEnd, operationTypeList, requestKey);
    const tracked = request.finally(() => {
      if (this.operationsLoadsInFlight.get(requestKey) === tracked) this.operationsLoadsInFlight.delete(requestKey);
    });
    this.operationsLoadsInFlight.set(requestKey, tracked);
    return tracked;
  }

  private async loadRemote(effectiveStart: string, effectiveEnd: string, operationTypeList: number[], requestKey: string): Promise<void> {
    const generation = this.generation;
    const token = this.session.token();
    if (!token) {
      this._operations.set([]);
      this._activeParkings.set([]);
      this.lastError.set('No hay una sesión OPS activa');
      this.source.set('error');
      this.activeSource.set('error');
      return;
    }
    const requestBody = {
      contractId: 0,
      dateStart: this.queryDate(effectiveStart, false),
      dateEnd: this.queryDate(effectiveEnd, true),
      operationTypeList,
    };
    this.loading.set(true);
    this.lastError.set(null);
    this.responseError.set(null);
    try {
      const response = await this.api.post<OperationResponseDto[]>(OPS_ENDPOINTS.user.operations, requestBody, { token });
      if (generation !== this.generation || requestKey !== this.requestedLoadKey) return;
      for (const key of this.readPaidFineKeys()) this.paidFineKeys.add(key);
      const operations = response.map((item) => this.mapRemoteOperation(item));
      this.reconcileLocallyEndedOperations(operations);
      this._operations.set(
        operations
          .filter((operation) => !this.isConfirmedPaidFine(operation))
          .map((operation) =>
            operation.timePeriod === 2 && this.locallyEndedOperationIds.has(operation.id) ? { ...operation, timePeriod: 1 } : operation,
          ),
      );
      this.source.set('remote');
      if (this.activeSource() !== 'idle') this.syncActiveParkingsFromOperations(this.syncedVehicles);
      this.lastSuccessfulLoad = { key: requestKey, at: Date.now() };
      if (this.historyRange) void this.loadHistory(this.historyRange.from, this.historyRange.to, { refresh: true });
    } catch (error) {
      if (generation !== this.generation || requestKey !== this.requestedLoadKey) return;
      this.responseError.set(error);
      this.lastError.set(error instanceof Error ? error.message : 'Error desconocido al cargar las operaciones');
      const errorDetails =
        error instanceof OpsApiError
          ? { kind: error.kind, status: error.status, backendError: error.backendError }
          : { message: error instanceof Error ? error.message : String(error) };
      console.warn('[OPS API] No se pudieron cargar las operaciones', JSON.stringify({ requestBody, error: errorDetails }));
      this.source.set('error');
    } finally {
      if (generation === this.generation && requestKey === this.requestedLoadKey) this.loading.set(false);
    }
  }

  loadHistory(dateStart: string, dateEnd: string, options: { refresh?: boolean } = {}): Promise<void> {
    const key = `${dateStart}|${dateEnd}`;
    if (this.historyInFlight?.key === key) return this.historyInFlight.promise;
    const pending: { key: string; promise: Promise<void> } = {
      key,
      promise: this.loadHistoryRemote(dateStart, dateEnd, options).finally(() => {
        if (this.historyInFlight === pending) this.historyInFlight = null;
      }),
    };
    this.historyInFlight = pending;
    return pending.promise;
  }

  private async loadHistoryRemote(dateStart: string, dateEnd: string, { refresh = false } = {}): Promise<void> {
    const keepResults =
      refresh && this._historyStatus() === 'ready' && this.historyRange?.from === dateStart && this.historyRange.to === dateEnd;
    this.historyRange = { from: dateStart, to: dateEnd };
    const generation = this.generation;
    const revision = ++this.historyRevision;
    const token = this.session.token();
    this._historyError.set(null);
    if (!token) {
      this._historyStatus.set('error');
      return;
    }
    if (!keepResults) this._historyStatus.set('loading');
    try {
      const response = await this.api.post<OperationResponseDto[]>(
        OPS_ENDPOINTS.user.operations,
        {
          contractId: 0,
          dateStart: this.queryDate(dateStart, false),
          dateEnd: this.queryDate(dateEnd, true),
          operationTypeList: [...DEFAULT_OPERATION_TYPES].sort((a, b) => a - b),
        },
        { token },
      );
      if (generation !== this.generation || revision !== this.historyRevision) return;
      this._historyOperations.set(
        response
          .map((item) => this.mapRemoteOperation(item))
          .filter((operation) => !this.isConfirmedPaidFine(operation))
          .map((operation) =>
            operation.timePeriod === 2 && this.locallyEndedOperationIds.has(operation.id) ? { ...operation, timePeriod: 1 } : operation,
          ),
      );
      this._historyStatus.set('ready');
    } catch (error) {
      if (generation !== this.generation || revision !== this.historyRevision) return;
      if (!keepResults) {
        this._historyError.set(error);
        this._historyStatus.set('error');
      }
      console.warn('[OPS API] No se pudo cargar el histórico por rango', error);
    }
  }

  clearHistory(): void {
    this.historyRevision++;
    this.historyRange = null;
    this.historyInFlight = null;
    this._historyOperations.set(null);
    this._historyStatus.set('idle');
    this._historyError.set(null);
  }

  async loadDetail(id: string): Promise<Operation | undefined> {
    if (!id) return undefined;
    const cached = this.getOperationById(id);
    if (cached) return cached;
    const generation = this.generation;
    await this.load(...this.lastLoadParameters);
    if (generation !== this.generation) return undefined;
    return this.getOperationById(id);
  }

  async loadParkingStatuses(
    vehicles: readonly { id: string; plate: string }[],
    contractId?: number,
    options: { reuseRecent?: boolean } = {},
  ): Promise<void> {
    const generation = this.generation;
    this.beginActiveLoading();
    try {
      await this.load(undefined, undefined, undefined, options);
      if (generation !== this.generation) return;
      this.syncActiveParkingsFromOperations(vehicles, contractId);
    } finally {
      if (generation === this.generation) this.endActiveLoading();
    }
  }

  loadDashboardParkingStatuses(vehicles: readonly { id: string; plate: string }[]): Promise<void> {
    this.syncActiveParkingsFromOperations(vehicles);
    return Promise.resolve();
  }

  syncActiveParkingsFromOperations(vehicles: readonly { id: string; plate: string }[], contractId?: number): void {
    if (this.source() !== 'remote') {
      this.activeSource.set('error');
      return;
    }

    this.syncedVehicles = vehicles;
    const allOperations = this._operations();
    const activeOperations = this.activeParkingOperations()
      .filter((operation) => contractId === undefined || operation.contractId === contractId)
      .map((operation) => this.enrichExtensionContext(operation, allOperations));
    const parkings = activeOperations
      .sort((a, b) => this.operationTimestamp(b) - this.operationTimestamp(a))
      .map((operation) => this.activeParkingFromOperation(operation, vehicles));
    this._activeParkings.set(parkings);
    this.activeSource.set('remote');
  }

  futureParkings(vehicles: readonly { id: string; plate: string }[]): ActiveParking[] {
    const operations = this.operations();
    return operations
      .filter(({ type, timePeriod }) => timePeriod === 3 && (type === OperationType.PARKING || type === OperationType.PARKING_EXTENSION))
      .map((operation) => this.enrichExtensionContext(operation, operations))
      .sort((a, b) => this.operationTimestamp(b) - this.operationTimestamp(a))
      .map((operation) => ({
        ...this.activeParkingFromOperation(operation, vehicles),
        refundable: operation.refundable ? 1 : 0,
        extension: operation.extension ? 1 : 0,
        canExtend: false,
      }));
  }

  private upsertActiveParking(parking: ActiveParking): void {
    this._activeParkings.update((current) => [...current.filter((item) => item.id !== parking.id), parking]);
  }

  /**
   * Removes only the confirmed parking while OPS propagates the unparking to
   * QueryUserOperationsAPI. The marker survives a page refresh in this tab.
   */
  markParkingEnded(parkingId: string): void {
    const parking = this.getActiveParking(parkingId);
    const operationId = parking?.operationId;
    if (!operationId) return;

    this.locallyEndedOperationIds.set(operationId, Date.now());
    this.persistLocallyEndedOperationIds();
    this._activeParkings.update((current) => current.filter((item) => item.id !== parkingId));
    this._operations.update((current) =>
      current.map((operation) =>
        operation.id === operationId && operation.timePeriod === 2 ? { ...operation, timePeriod: 1 } : operation,
      ),
    );
  }

  markFinePaid(id: string, context?: { contractId: number; fineNumber: string }): void {
    const fine = context ? { id, ...context, type: OperationType.UNPAID_FINES } : this.getOperationById(id);
    if (!fine || fine.type !== OperationType.UNPAID_FINES) return;
    this.paidFineKeys.add(this.fineKey(fine));
    this._operations.update((operations) => operations.filter((operation) => !this.isConfirmedPaidFine(operation)));
    this._historyOperations.update((operations) => operations?.filter((operation) => !this.isConfirmedPaidFine(operation)) ?? null);
    try {
      sessionStorage.setItem('urbanoa.operations.paid-fines', JSON.stringify([...this.paidFineKeys]));
    } catch {
      /* In-memory guard remains. */
    }
  }

  private fineKey(operation: Pick<Operation, 'id' | 'contractId' | 'fineNumber'>): string {
    return JSON.stringify([operation.contractId ?? 0, operation.fineNumber || operation.id]);
  }

  private isConfirmedPaidFine(operation: Operation): boolean {
    return operation.type === OperationType.UNPAID_FINES && this.paidFineKeys.has(this.fineKey(operation));
  }

  private readPaidFineKeys(): string[] {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem('urbanoa.operations.paid-fines') ?? '[]');
      return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];
    } catch {
      return [];
    }
  }

  private activeParkingFromOperation(operation: Operation, vehicles: readonly { id: string; plate: string }[]): ActiveParking {
    const plate = operation.plate ?? '';
    const vehicle = vehicles.find((item) => this.normalizePlate(item.plate) === this.normalizePlate(plate));
    const start = this.operationDateTime(operation.startDate ?? operation.date, operation.startTime);
    const end = this.operationDateTime(operation.endDate ?? operation.date, operation.endTime);
    const now = this.api.serverNow ? this.api.serverNow() : new Date();
    const localToday = formatLocalCalendarDate(now);
    const startDate = operation.startDate ?? operation.date;
    const endDate = operation.endDate ?? operation.date;
    const countdownFrom = Math.max(now.getTime(), start.getTime());
    const remainingSeconds = Math.max(0, Math.floor((end.getTime() - countdownFrom) / 1000));
    const hours = String(Math.floor(remainingSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((remainingSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(remainingSeconds % 60).padStart(2, '0');
    return {
      id: `operation-${operation.id}`,
      plate,
      vehicleId: vehicle?.id ?? plate,
      cityName: operation.cityName,
      zoneName: operation.zoneName,
      sectorName: operation.sectorName,
      zone: operation.sectorName || operation.zoneName || operation.zone || '',
      amount: operation.amount,
      startTime: operation.startTime ?? '',
      startDayLabel: calendarRelativeDayLabel(startDate, localToday),
      durationLabel: operation.durationLabel ?? '0 min',
      timeRemaining: `${hours}:${minutes}:${seconds}`,
      countdownStartsAt: start.getTime(),
      endTime: operation.endTime ?? '',
      endDayLabel: calendarRelativeDayLabel(endDate, localToday),
      latitude: operation.latitude,
      longitude: operation.longitude,
      street: operation.street,
      operationId: operation.id,
      operationDate: operation.operationDate,
      opBaseId: operation.relatedOperationId ?? operation.operationNumber,
      paymentBreakdown: operation.paymentBreakdown,
      cardId: operation.cardId,
      cardLabel: operation.cardLabel,
      contractId: operation.contractId,
      tariffId: operation.ticketId,
      sectorId: operation.sectorId,
      sectorColor: operation.sectorColor,
      canExtend: operation.extension === 2,
      extension: operation.extension,
      refundable: operation.refundable,
    };
  }

  private beginActiveLoading(): void {
    this.activeLoadingRequests += 1;
    this._activeLoading.set(true);
  }

  private endActiveLoading(): void {
    this.activeLoadingRequests = Math.max(0, this.activeLoadingRequests - 1);
    this._activeLoading.set(this.activeLoadingRequests > 0);
  }

  operationTimestamp(operation: Operation): number {
    const timestamp = operation.operationDate ? parseOpsDate(operation.operationDate).getTime() : NaN;
    return Number.isFinite(timestamp) ? timestamp : this.operationDateTime(operation.date, operationTime(operation)).getTime();
  }

  private operationDateTime(date: string, time?: string): Date {
    const [day, month, year] = date.split('/').map(Number);
    const [hours = 0, minutes = 0] = (time ?? '').split(':').map(Number);
    if (![day, month, year, hours, minutes].every(Number.isFinite)) return new Date(0);
    const two = (value: number): string => String(value).padStart(2, '0');
    return parseOpsDate(`${two(hours)}${two(minutes)}00${two(day)}${two(month)}${two(year % 100)}`);
  }

  private enrichExtensionContext(operation: Operation, allOperations: readonly Operation[]): Operation {
    if (operation.type !== OperationType.PARKING_EXTENSION) return operation;

    const relatedId = operation.relatedOperationId;
    const candidates = allOperations
      .filter(
        (candidate) =>
          candidate.type === OperationType.PARKING &&
          this.normalizePlate(candidate.plate ?? '') === this.normalizePlate(operation.plate ?? '') &&
          (operation.contractId === undefined || candidate.contractId === operation.contractId),
      )
      .sort((left, right) => this.operationTimestamp(right) - this.operationTimestamp(left));
    const base =
      candidates.find((candidate) => relatedId && (candidate.id === relatedId || candidate.operationNumber === relatedId)) ??
      candidates.find(
        (candidate) =>
          (operation.sectorId === undefined || candidate.sectorId === operation.sectorId) &&
          this.operationTimestamp(candidate) <= this.operationTimestamp(operation),
      );
    if (!base) return operation;

    return {
      ...operation,
      startTime: operation.startTime ?? base.startTime,
      startDate: operation.startDate ?? base.startDate,
      endTime: operation.endTime ?? base.endTime,
      endDate: operation.endDate ?? base.endDate,
      durationLabel: operation.durationLabel ?? base.durationLabel,
      zone: operation.zone ?? base.zone,
      cityId: operation.cityId ?? base.cityId,
      cityName: operation.cityName ?? base.cityName,
      zoneId: operation.zoneId ?? base.zoneId,
      zoneName: operation.zoneName ?? base.zoneName,
      sectorId: operation.sectorId ?? base.sectorId,
      sectorName: operation.sectorName ?? base.sectorName,
      sectorColor: operation.sectorColor ?? base.sectorColor,
      street: operation.street ?? base.street,
      latitude: operation.latitude ?? base.latitude,
      longitude: operation.longitude ?? base.longitude,
      ticketId: operation.ticketId ?? base.ticketId,
      ticketName: operation.ticketName ?? base.ticketName,
    };
  }

  async loadReceipt(id: string): Promise<unknown | null> {
    const operation = await this.loadDetail(id);
    return operation ?? null;
  }

  isVehicleParked(vehicleId: string): boolean {
    return this._activeParkings().some((p) => p.vehicleId === vehicleId);
  }

  isPlateParked(plate: string): boolean {
    const normalizedPlate = this.normalizePlate(plate);
    return this._activeParkings().some((p) => this.normalizePlate(p.plate) === normalizedPlate);
  }

  getActiveParking(id: string): ActiveParking | undefined {
    return this._activeParkings().find((p) => p.id === id);
  }

  restoreActiveParking(parking: ActiveParking): void {
    this.upsertActiveParking(parking);
  }

  getOperationById(id: string): Operation | undefined {
    return this._operations().find((op) => op.id === id) ?? this._historyOperations()?.find((op) => op.id === id);
  }

  private todayDateString(): string {
    const d = this.api.serverNow ? this.api.serverNow() : new Date();
    return formatOpsCalendarDate(d);
  }

  private normalizePlate(plate: string): string {
    return plate.replace(/\s+/g, '').toLocaleUpperCase('es');
  }

  private readLocallyEndedOperationIds(): Map<string, number> {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(ENDED_PARKINGS_SESSION_KEY) ?? '[]') as unknown;
      if (!Array.isArray(parsed)) return new Map();
      const minimumTimestamp = Date.now() - ENDED_PARKING_TTL_MS;
      return new Map(
        parsed.filter(
          (entry): entry is [string, number] =>
            Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number' && entry[1] >= minimumTimestamp,
        ),
      );
    } catch {
      return new Map();
    }
  }

  private reconcileLocallyEndedOperations(operations: readonly Operation[]): void {
    let changed = false;
    for (const [operationId, timestamp] of this.locallyEndedOperationIds) {
      const remoteOperation = operations.find((operation) => operation.id === operationId);
      if (timestamp < Date.now() - ENDED_PARKING_TTL_MS || (remoteOperation && remoteOperation.timePeriod !== 2)) {
        this.locallyEndedOperationIds.delete(operationId);
        changed = true;
      }
    }
    if (changed) this.persistLocallyEndedOperationIds();
  }

  private persistLocallyEndedOperationIds(): void {
    try {
      sessionStorage.setItem(ENDED_PARKINGS_SESSION_KEY, JSON.stringify([...this.locallyEndedOperationIds]));
    } catch {
      // Session storage may be unavailable in restricted browser contexts.
    }
  }

  private opsDate(date: Date): string {
    return formatOpsDate(date);
  }

  private queryDate(value: string, endOfDay: boolean): string {
    if (/^\d{12}$/.test(value)) return value;
    const parsed = parseOpsDate(`${endOfDay ? '235959' : '000000'}${value.slice(8, 10)}${value.slice(5, 7)}${value.slice(2, 4)}`);
    return this.opsDate(Number.isNaN(parsed.getTime()) ? (endOfDay ? new Date(2099, 11, 31, 23, 59, 59) : new Date(2000, 0, 1)) : parsed);
  }

  private mapRemoteOperation(item: OperationResponseDto): Operation {
    // APK PaymentMethodType: 7 = card, 8 = wallet, 9 = mixed.
    // A single card payment can occupy slot 1; slot order is not its type.
    const firstAmount = Math.abs(item.amountPaymentMethod1 ?? 0) / 100;
    const secondAmount = Math.abs(item.amountPaymentMethod2 ?? 0) / 100;
    const paymentBreakdown: Operation['paymentBreakdown'] = {
      walletAmount: item.paymentMethod === 8 ? firstAmount + secondAmount : item.paymentMethod === 9 ? firstAmount : 0,
      cardAmount: item.paymentMethod === 7 ? firstAmount + secondAmount : item.paymentMethod === 9 ? secondAmount : 0,
      cardLabel: (item.paymentMethod === 7 ? item.descPaymentMethod1 || item.descPaymentMethod2 : item.descPaymentMethod2) ?? undefined,
    };
    const remoteAmount =
      item.operationType === OperationType.UNPAID_FINES && !item.paymentAmount ? (item.fineAmount ?? 0) : (item.paymentAmount ?? 0);
    const amount = remoteAmount / 100;
    const start = this.dateTimePart(item.parkingStartDate);
    const end = this.dateTimePart(item.parkingEndDate);
    const operationTime = this.dateTimePart(item.opDate);
    const startTime =
      item.operationType === OperationType.PARKING_EXTENSION
        ? start
        : [OperationType.PARKING, OperationType.REFUND].includes(item.operationType)
          ? (start ?? operationTime)
          : operationTime;
    const duration = item.duration ?? item.parkingDuration;
    const fineStatus = [1, 2, 3].includes(item.fineStatus ?? 0) ? (item.fineStatus as 1 | 2 | 3) : undefined;
    return {
      id: String(
        item.operationNumber ??
          item.opBaseId ??
          (item.operationType === OperationType.UNPAID_FINES && item.fineNumber
            ? `${item.operationType}-${item.fineNumber}`
            : `${item.operationType}-${item.opDate}-${item.plate ?? ''}`),
      ),
      operationNumber: item.operationNumber == null ? undefined : String(item.operationNumber),
      type: (Object.values(OperationType).includes(item.operationType) ? item.operationType : OperationType.PARKING) as OperationType,
      plate: item.plate ?? null,
      date: this.datePart(item.opDate),
      operationDate: item.opDate,
      operationTime,
      amount: [OperationType.TOP_UP, OperationType.REFUND].includes(item.operationType) ? amount : -Math.abs(amount),
      paymentMethod: item.paymentMethod,
      newBalance: item.newBalance == null ? undefined : item.newBalance / 100,
      zone: item.sectorDesc ?? item.zoneDesc ?? null,
      startTime,
      endTime: end,
      startDate: this.datePartOptional(item.parkingStartDate),
      endDate: this.datePartOptional(item.parkingEndDate),
      durationLabel: duration == null ? undefined : formatParkingDuration(duration),
      relatedOperationId: item.opBaseId ? String(item.opBaseId) : undefined,
      cardId: (
        item.operationType === OperationType.TOP_UP
          ? (item.idPaymentMethod1 ?? item.idPaymentMethod2)
          : (item.idPaymentMethod2 ?? item.idPaymentMethod1)
      )
        ? String(
            item.operationType === OperationType.TOP_UP
              ? (item.idPaymentMethod1 ?? item.idPaymentMethod2)
              : (item.idPaymentMethod2 ?? item.idPaymentMethod1),
          )
        : undefined,
      cardLabel:
        (item.operationType === OperationType.TOP_UP
          ? (item.descPaymentMethod1 ?? item.descPaymentMethod2)
          : (item.descPaymentMethod2 ?? item.descPaymentMethod1)) ?? undefined,
      paymentBreakdown,
      contractId: item.contractId,
      contractName: item.contractName ?? undefined,
      fineNumber: item.fineNumber ?? undefined,
      fineProcessingDate: this.dateTimeLabel(item.fineProcessingDate),
      fineArticle: item.fineArticle ?? item.farticle ?? undefined,
      fineVehicleColor: item.fcolor ?? undefined,
      fineVehicleMake: item.fmake ?? undefined,
      fineStatus,
      fineStreet: item.fineStreet ?? item.fstreet ?? undefined,
      fineStreetNumber: item.fineStreetNumber ?? item.fstrnum ?? undefined,
      fineValidDate: this.dateTimeLabel(item.fineValidDate),
      fineAmount: item.fineAmount == null ? undefined : Math.abs(item.fineAmount) / 100,
      cityId: item.cityId,
      cityName: item.cityName ?? item.contractName ?? undefined,
      zoneId: item.zoneId,
      zoneName: item.zoneDesc ?? undefined,
      sectorId: item.sectorId,
      sectorName: item.sectorDesc ?? undefined,
      sectorColor: item.sectorColor ?? undefined,
      latitude: item.latitude ?? undefined,
      longitude: item.longitude ?? undefined,
      timePeriod: [1, 2, 3].includes(item.timePeriod ?? 0) ? (item.timePeriod as 1 | 2 | 3) : undefined,
      refundable: this.refundableOption(item.refundable),
      extension: this.refundableOption(item.extension),
      ticketId: item.ticketId ?? undefined,
      ticketName: item.ticketDesc ?? undefined,
      street: item.pstreet ?? undefined,
    };
  }

  private refundableOption(value: number | string | null | undefined): 0 | 1 | 2 | undefined {
    const normalized = Number(value);
    return normalized === 0 || normalized === 1 || normalized === 2 ? normalized : undefined;
  }

  private datePartOptional(value: string | null | undefined): string | undefined {
    return value ? this.datePart(value) : undefined;
  }

  private dateTimeLabel(value: string | null | undefined): string | undefined {
    if (!value) return undefined;
    const date = this.datePart(value);
    const time = this.dateTimePart(value);
    return time ? `${date} | ${time}` : date;
  }

  private datePart(value: string | null | undefined): string {
    if (!value) return this.todayDateString();
    const parsed = this.parseBackendDate(value);
    return Number.isNaN(parsed.getTime()) ? value.slice(0, 10) : formatOpsCalendarDate(parsed);
  }

  private dateTimePart(value: string | null | undefined): string | undefined {
    if (!value) return undefined;
    const parsed = this.parseBackendDate(value);
    return Number.isNaN(parsed.getTime()) ? value.slice(11, 16) : formatOpsTime(parsed);
  }

  private parseBackendDate(value: string): Date {
    if (/^\d{12}$/.test(value)) {
      return parseOpsDate(value);
    }
    return new Date(value);
  }
}

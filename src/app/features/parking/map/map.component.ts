import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { readDesignToken } from '../../../shared/styles/design-token';
import { RuntimeStyleDirective } from '../../../shared/directives/runtime-style.directive';
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import * as L from 'leaflet';
import { preferredVehicle, type Vehicle } from '../../../shared/models/vehicle';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingFlowQuery, readParkingFlowQuery } from '../parking-flow.model';
import { VehicleService } from '../../../core/services/vehicle.service';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import { ParkingSessionService } from '../../../core/services/parking-session.service';
import { TranslationService } from '../../../core/services/translation.service';
import { MapLocationControlComponent } from './map-location-control.component';
import { MapGeolocationService, type GeoFix } from './map-geolocation.service';
import { DeviceContextService } from '../../../core/services/device-context.service';
import { CitiesService, type ParkingMunicipio } from '../../../core/services/cities.service';
import { ParkingApiService } from '../../../core/services/parking-api.service';
import { GoogleMapsLoaderService } from '../../../core/services/google-maps-loader.service';
import { LocalityService } from '../../../core/services/locality.service';
import { MapStretchesService } from '../../../core/services/map-stretches.service';
import { createGoogleMapStyle } from '../../../shared/maps/google-map-style';

const USER_LOCATION_ZOOM = 17;
const CITY_ZOOM = 15;
const ZONES_ZOOM = 13;
const CITY_PADDING = 16;
const OVERVIEW_PADDING = 48;
const LOCALITY_DEBOUNCE_MS = 500;
const HANDHELD_REFINE_WINDOW_MS = 15_000;
const DESKTOP_REFINE_WINDOW_MS = 6_000;

interface MapPoint {
  lat: number;
  lng: number;
}

interface MapParkingZone {
  zoneId: number;
  name: string;
  localizedNames?: string[];
  color: string;
  points: L.LatLngTuple[];
  leafletLayer?: L.Polygon;
  googleLayer?: google.maps.Polygon;
}

@Component({
  selector: 'app-parking-map',
  imports: [
    OpsErrorModalComponent,
    AppIconComponent,
    RuntimeStyleDirective,
    RouterLink,
    LoaderComponent,
    TranslatePipe,
    MapLocationControlComponent,
  ],
  template: `
    <app-loader [visible]="mapLoading()" [message]="'parking.map.loading' | translate" imageSrc="/assets/brand/login-logo.jpg" />
    <section class="parking-map-page">
      <header class="map-heading">
        <div>
          <p>{{ 'parking.map.kicker' | translate }}</p>
          <h1>{{ 'parking.map.title' | translate }}</h1>
        </div>
        <a routerLink="/app/parking/cities" [queryParams]="vehicleQueryParams()" class="btn btn-secondary">{{
          'parking.map.searchMunicipio' | translate
        }}</a>
      </header>
      @if (flowError()) {
        <p class="flow-warning">{{ 'parking.flow.missingData' | translate }}</p>
      }

      <div class="map-frame">
        <div class="map-canvas">
          <div #mapContainer class="leaflet-map" [attr.aria-label]="'parking.map.ariaLabel' | translate"></div>
          @if (!overview()) {
            <div class="map-target" aria-hidden="true"></div>
          }
          @if (!mapLoading() && !zonesLoading() && !mapError() && !overview()) {
            <div class="map-zone-label" [class.map-zone-label-unavailable]="!markerZone()" role="status" [attr.aria-busy]="mapMoving()">
              <app-icon class="map-zone-car" name="parkingMarkerCar" [size]="24" [appRuntimeStyle]="markerIconStyle()" />
              <span>{{ markerName() || ('parking.timeSteps.ticketUnavailable' | translate) }}</span>
            </div>
          }
          <app-map-location-control [state]="locationState()" (locate)="locateUser()" />
        </div>

        <section class="parking-controls">
          <div class="municipio-control">
            <a routerLink="/app/parking/cities" [queryParams]="vehicleQueryParams()" class="search-control"
              ><span aria-hidden="true"><app-icon name="searchBlack24" [size]="20" [stroke]="false" /></span
              ><span
                ><small>{{ 'parking.map.municipio' | translate }}</small
                ><strong>{{ localityName() || selected.nombre || ('parking.map.selectCity' | translate) }}</strong></span
              ><app-icon class="search-chevron" name="chevrolenRight" [size]="20" [stroke]="false"
            /></a>
            @if (selected.id) {
              <div class="municipio-actions">
                <a
                  routerLink="/app/parking/city-info"
                  [queryParams]="{
                    city: selected.id,
                    cityId: selected.contractId,
                    vehicleId: selectedVehicle()?.id,
                    plate: selectedVehicle()?.plate,
                  }"
                  class="municipio-info municipio-details"
                  [attr.aria-label]="'parking.map.municipioInfo' | translate"
                  ><app-icon name="info" [size]="21" [stroke]="false"
                /></a>
                <a
                  routerLink="/app/parking/streets"
                  [queryParams]="streetsQueryParams()"
                  class="municipio-info municipio-streets"
                  [attr.aria-label]="'parking.selectStreet' | translate"
                  ><app-icon name="searchBlack24" [size]="18" [stroke]="false"
                /></a>
              </div>
            }
          </div>

          <div class="vehicle-control-wrapper" [class.selector-open]="showVehicleSelector()">
            <button type="button" class="vehicle-control" [disabled]="!hasAvailableVehicles()" (click)="toggleVehicleSelector()">
              <span class="vehicle-control-icon"><app-icon name="car" [size]="20" [stroke]="false" /></span>
              <span
                ><small>{{ 'parking.map.vehicle' | translate }}</small
                ><strong>{{ selectedVehicle()?.plate ?? (vehiclePlaceholderKey() | translate) }}</strong></span
              >
              <app-icon name="chevrolenRight" class="vehicle-control-chevron" [size]="20" [stroke]="false" />
            </button>

            @if (hasAvailableVehicles()) {
              <div class="vehicle-selector-dropdown" [class.is-open]="showVehicleSelector()" role="listbox">
                @for (v of vehicles(); track v.id) {
                  <button
                    type="button"
                    class="vehicle-option"
                    [class.selected]="v === selectedVehicle()"
                    [class.favorite]="v.isDefault"
                    [class.parked]="isParkedIn(v)"
                    (click)="selectVehicle(v)"
                  >
                    <app-icon class="vehicle-option-icon" name="car" [size]="22" [stroke]="false" />
                    <span class="vehicle-option-text">
                      @if (v.isDefault) {
                        <small>{{ 'account.vehicleFavorite' | translate }}</small>
                      } @else if (v.label) {
                        <small>{{ translateLabel(v.label) }}</small>
                      }
                      <strong>{{ v.plate }}</strong>
                    </span>
                    @if (isParkedIn(v)) {
                      <span class="badge badge-warning">{{ 'account.vehicle.alreadyParked' | translate }}</span>
                    } @else if (v === selectedVehicle()) {
                      <app-icon class="vehicle-option-check" name="check" [size]="20" [stroke]="false" />
                    }
                  </button>
                }
              </div>
            }
          </div>

          @if (localityName()) {
            <p class="locality-unavailable" role="status">{{ 'parking.map.cityNotAvailable' | translate }}</p>
          } @else {
            @if (sectorResolving()) {
              <p class="select-hint" role="status">{{ 'parking.map.resolvingSector' | translate }}</p>
            } @else if (!selectedZone()) {
              <p class="select-hint">{{ 'parking.map.selectHint' | translate }}</p>
            }
            <button type="button" class="btn btn-primary btn-block" [disabled]="!canStartParking()" (click)="startParking()">
              {{ 'parking.map.parkHere' | translate }}
            </button>
          }
          @if (!hasAvailableVehicles() && !initialDataLoading()) {
            <p class="flow-warning">{{ 'parking.map.noVehiclesAvailable' | translate }}</p>
          }
        </section>
      </div>
    </section>
    @if (mapError()) {
      <app-ops-error-modal [error]="mapResponseError()" fallbackKey="parking.map.errorZones" />
    } @else if (sectorError()) {
      <app-ops-error-modal [error]="sectorResponseError()" fallbackKey="parking.map.sectorNotFound" (closed)="sectorError.set(false)" />
    }
  `,
  styleUrls: ['./map.component.css', './parking-controls.css'],
  providers: [MapGeolocationService],
})
export class ParkingMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapContainer', { static: true }) private readonly mapContainer!: ElementRef<HTMLElement>;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(ParkingFlowStore);
  private readonly vehicleService = inject(VehicleService);
  private readonly locationSettings = inject(LocationSettingsService);
  private readonly translationService = inject(TranslationService);
  private readonly citiesService = inject(CitiesService);
  private readonly parkingApi = inject(ParkingApiService);
  private readonly googleMapsLoader = inject(GoogleMapsLoaderService);
  private readonly device = inject(DeviceContextService);
  private readonly geolocation = inject(MapGeolocationService);
  private readonly localities = inject(LocalityService);
  private readonly stretches = inject(MapStretchesService);
  private readonly query: ParkingFlowQuery = readParkingFlowQuery(this.route);
  private leafletMap?: L.Map;
  private leafletZoom?: L.Control.Zoom;
  private googleMap?: google.maps.Map;
  private compactZoom?: boolean;
  private zoneLayer?: L.FeatureGroup;
  private resizeObserver?: ResizeObserver;
  private resizeFrame?: number;
  private leafletLocationMarker?: L.CircleMarker;
  private googleLocationMarker?: google.maps.Circle;
  private destroyed = false;
  private centeredOnUser = false;
  private cityChosen = false;
  private cities: ParkingMunicipio[] = [];
  private zonesVersion = 0;
  private localityVersion = 0;
  private localityTimer?: ReturnType<typeof setTimeout>;
  private leafletCityMarkers?: L.LayerGroup;
  private googleCityMarkers: google.maps.Marker[] = [];
  readonly overview = signal(false);
  readonly localityName = signal('');
  private readonly zones: MapParkingZone[] = [];
  readonly mapMoving = signal(false);
  private selectedPoint?: MapPoint;
  private sectorRequestVersion = 0;
  private readonly selectedState = signal<ParkingMunicipio>(EMPTY_CITY);
  get selected(): ParkingMunicipio {
    return this.selectedState();
  }
  readonly mapLoading = signal(true);
  readonly zonesLoading = signal(false);
  readonly flowError = signal(this.route.snapshot.queryParamMap.get('flowError') === 'missingData');
  readonly mapError = signal(false);
  readonly mapResponseError = signal<unknown>(null);
  readonly sectorResponseError = signal<unknown>(null);
  readonly sectorResolving = signal(false);
  readonly sectorError = signal(false);
  readonly locationState = this.geolocation.state;
  private readonly showLocationFix = effect(() => {
    const fix = this.geolocation.fix();
    if (fix) untracked(() => this.showUserLocation(fix));
  });
  readonly selectedZone = signal<MapParkingZone | null>(null);
  readonly markerZone = signal<MapParkingZone | null>(null);
  readonly markerName = computed(() => {
    const zone = this.markerZone();
    if (!zone) return '';
    const localeIndex = { es: 0, eu: 1, uk: 2, fr: 3 }[this.translationService.currentLang$()];
    return zone.localizedNames?.[localeIndex] || zone.name;
  });
  readonly markerIconStyle = computed(() => {
    const color = this.markerZone()?.color;
    return { '--map-marker-sector-color': color ? '#' + color : null };
  });
  readonly vehicles = this.vehicleService.vehicles;
  private readonly parkingSessionService = inject(ParkingSessionService);
  readonly isParkedIn = (vehicle: Vehicle) =>
    this.parkingSessionService.isVehicleParked(vehicle.id) || this.parkingSessionService.isVehicleParked(vehicle.plate);

  translateLabel(value?: string): string {
    return this.translationService.translateLabel(value);
  }
  readonly availableVehicles = computed(() => this.vehicles());
  readonly hasAvailableVehicles = computed(() => this.availableVehicles().length > 0);
  readonly vehiclesLoading = computed(() => this.vehicleService.source() === 'idle');
  readonly initialDataLoading = computed(() => this.mapLoading() || this.vehiclesLoading());
  readonly vehiclePlaceholderKey = computed(() => (this.initialDataLoading() ? 'parking.map.loadingVehicles' : 'parking.map.noVehicles'));
  readonly selectedVehicle = signal<Vehicle | null>(
    this.availableVehicles().find((vehicle) => vehicle.id === this.query.vehicleId || vehicle.plate === this.query.plate) ??
      preferredVehicle(this.availableVehicles()),
  );
  readonly canStartParking = computed(() => {
    const zone = this.selectedZone();
    const vehicle = this.selectedVehicle();
    return Boolean(zone && vehicle && !this.mapError() && !this.sectorResolving());
  });
  readonly showVehicleSelector = signal(false);
  private readonly syncSelectedVehicle = effect(() => {
    const vehicleId = this.store.vm().vehicleId;
    const vehicle = this.availableVehicles().find((item) => item.id === vehicleId);
    if (vehicle && this.selectedVehicle()?.id !== vehicle.id) this.selectedVehicle.set(vehicle);
  });

  // Clear selected vehicle and selector when the vehicle is removed from the list
  private readonly clearSelectedVehicleOnRemoval = effect(() => {
    const vehicle = this.selectedVehicle();
    if (vehicle && !this.vehicles().some((v) => v.id === vehicle.id)) {
      this.selectedVehicle.set(null);
      this.showVehicleSelector.set(false);
    }
  });

  toggleVehicleSelector(): void {
    if (!this.hasAvailableVehicles()) return;
    this.showVehicleSelector.update((open) => !open);
  }

  selectVehicle(vehicle: Vehicle): void {
    this.selectedVehicle.set(vehicle);
    this.store.selectVehicle(vehicle.id, vehicle.plate);
    this.showVehicleSelector.set(false);
  }

  vehicleQueryParams(): Record<string, string> {
    const vehicle = this.selectedVehicle();
    const params: Record<string, string> = {};
    if (this.selected.id) {
      params['city'] = this.selected.id;
      params['cityId'] = String(this.selected.contractId);
      params['cityName'] = this.selected.nombre;
    }
    if (vehicle) {
      params['vehicleId'] = vehicle.id;
      params['plate'] = vehicle.plate;
    }
    return params;
  }

  streetsQueryParams(): Record<string, string> {
    return { ...this.vehicleQueryParams(), origin: 'map' };
  }

  async ngAfterViewInit(): Promise<void> {
    const vehiclesRequest = this.vehicleService.load({ reuseRecent: true });
    vehiclesRequest.catch(() => undefined);
    try {
      const selectableCities = await this.citiesService.previewCities();
      if (this.destroyed) return;
      const requestedContractId = Number(this.query.cityId);
      const chosen =
        selectableCities.find((city) => city.contractId === requestedContractId) ??
        selectableCities.find((city) => city.id === this.query.city) ??
        selectableCities.find((city) => city.contractId === this.locationSettings.browsedContractId());
      if (!selectableCities.length) throw new Error('No hay contratos de aparcamiento disponibles');
      this.cities = selectableCities;
      this.cityChosen = Boolean(chosen);
      this.selectedState.set(chosen ?? EMPTY_CITY);
    } catch (error) {
      this.showMapError(error);
      return;
    }
    const points = this.initialPoints();
    if (!points.length) {
      this.mapError.set(true);
      this.mapLoading.set(false);
      return;
    }
    const googleMaps = await this.googleMapsLoader.load();
    if (this.destroyed) return;
    if (googleMaps) this.initializeGoogleMap(googleMaps, points);
    else this.initializeLeafletMap(points);
    if (!this.cityChosen) {
      this.overview.set(true);
      this.showCityMarkers(true);
    }
    this.mapLoading.set(false);
    this.resizeObserver = new ResizeObserver(() => this.scheduleMapResize());
    this.resizeObserver.observe(this.mapContainer.nativeElement);
    this.scheduleMapResize();
    void this.autoLocate();
    void this.loadRealZones();
    void this.confirmCities();
    try {
      await vehiclesRequest;
      if (this.destroyed) return;
      const currentId = this.selectedVehicle()?.id;
      this.selectedVehicle.set(
        this.availableVehicles().find((vehicle) => vehicle.id === currentId) ??
          this.availableVehicles().find((vehicle) => vehicle.id === this.query.vehicleId || vehicle.plate === this.query.plate) ??
          preferredVehicle(this.availableVehicles()),
      );
      const vehicle = this.selectedVehicle();
      if (vehicle) this.store.startNewParking(vehicle.id, vehicle.plate);
      await this.parkingSessionService.loadParkingStatuses(this.vehicles(), undefined, { reuseRecent: true });
    } catch (error) {
      if (!this.destroyed) {
        this.mapResponseError.set(error);
        this.mapError.set(true);
      }
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cancelLocalityLookup();
    this.showCityMarkers(false);
    this.sectorRequestVersion++;
    this.resizeObserver?.disconnect();
    if (this.resizeFrame !== undefined) cancelAnimationFrame(this.resizeFrame);
    this.leafletMap?.remove();
    this.googleLocationMarker?.setMap(null);
    if (this.googleMap) google.maps.event.clearInstanceListeners(this.googleMap);
    for (const zone of this.zones) if (zone.googleLayer) google.maps.event.clearInstanceListeners(zone.googleLayer);
  }

  locateUser(): void {
    if (this.locationState() === 'locating') return;
    this.centeredOnUser = false;
    const handheld = this.device.handheld();
    this.geolocation.start({ follow: handheld, refineWindowMs: handheld ? HANDHELD_REFINE_WINDOW_MS : DESKTOP_REFINE_WINDOW_MS });
  }

  private showMapError(error: unknown): void {
    this.mapResponseError.set(error);
    this.mapError.set(true);
    this.mapLoading.set(false);
  }

  private async confirmCities(): Promise<void> {
    try {
      const { data } = await this.citiesService.getCities();
      if (this.destroyed) return;
      const confirmed = this.citiesService.selectableCities(data);
      if (!confirmed.length) throw new Error('No hay contratos de aparcamiento disponibles');
      this.cities = confirmed;
      if (this.selected.id && !confirmed.some((city) => city.contractId === this.selected.contractId)) this.leaveCity();
      if (this.overview()) {
        this.showCityMarkers(false);
        this.showCityMarkers(true);
      }
    } catch (error) {
      if (!this.destroyed) this.showMapError(error);
    }
  }

  private async autoLocate(): Promise<void> {
    if (this.cityChosen) return;
    const permission = await this.locationSettings.refreshPermissionState();
    if (this.destroyed || permission === 'denied' || permission === 'unsupported') return;
    if (permission === 'granted' || this.device.handheld()) this.locateUser();
  }

  private showUserLocation(fix: GeoFix): void {
    const firstFix = !this.centeredOnUser;
    if (this.leafletMap) {
      const point: L.LatLngExpression = [fix.lat, fix.lng];
      if (this.leafletLocationMarker) this.leafletLocationMarker.setLatLng(point);
      else {
        this.leafletLocationMarker = L.circleMarker(point, {
          radius: 9,
          color: readDesignToken('--color-on-primary'),
          weight: 3,
          fillColor: readDesignToken('--color-map-location'),
          fillOpacity: 1,
        }).addTo(this.leafletMap);
      }
      if (firstFix) this.leafletMap.flyTo(point, USER_LOCATION_ZOOM, { duration: 0.8 });
      else this.leafletMap.panTo(point);
    } else if (this.googleMap) {
      const center = { lat: fix.lat, lng: fix.lng };
      if (this.googleLocationMarker) this.googleLocationMarker.setCenter(center);
      else {
        this.googleLocationMarker = new google.maps.Circle({
          map: this.googleMap,
          center,
          radius: 7,
          strokeColor: readDesignToken('--color-on-primary'),
          strokeWeight: 3,
          fillColor: readDesignToken('--color-map-location'),
          fillOpacity: 1,
        });
      }
      this.googleMap.panTo(center);
      if (firstFix) this.googleMap.setZoom(USER_LOCATION_ZOOM);
    } else {
      return;
    }
    this.centeredOnUser = true;
  }

  private scheduleMapResize(): void {
    if (this.resizeFrame !== undefined) cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = undefined;
      this.leafletMap?.invalidateSize({ animate: false });
      if (this.googleMap) google.maps.event.trigger(this.googleMap, 'resize');
      const compact = window.matchMedia('(max-width: 959px)').matches;
      if (compact === this.compactZoom) return;
      this.compactZoom = compact;
      this.leafletZoom?.setPosition(compact ? 'bottomleft' : 'topright');
      if (this.googleMap) {
        const { LEFT_BOTTOM, RIGHT_TOP } = google.maps.ControlPosition;
        this.googleMap.setOptions({ zoomControlOptions: { position: compact ? LEFT_BOTTOM : RIGHT_TOP } });
      }
    });
  }

  async startParking(): Promise<void> {
    const zone = this.selectedZone();
    const center = this.selectedPoint;
    const vehicle = this.selectedVehicle();
    if (!zone || !center || !vehicle || !this.canStartParking()) return;
    const requestVersion = ++this.sectorRequestVersion;
    this.sectorError.set(false);
    this.sectorResponseError.set(null);
    this.sectorResolving.set(true);

    try {
      const sectors = await this.parkingApi.sectors({
        contractId: this.selected.contractId,
        latitude: center.lat,
        longitude: center.lng,
      });
      if (requestVersion !== this.sectorRequestVersion || this.selectedVehicle()?.id !== vehicle.id || this.mapError()) return;

      // A KML zone identifier can correspond to a sector ID or to a zone ID in OPS.
      const validSectors = sectors.filter((sector) => sector.sectorId > 0);
      const match =
        validSectors.find((sector) => sector.sectorId === zone.zoneId) ??
        validSectors.find((sector) => sector.zoneId === zone.zoneId) ??
        validSectors[0];
      if (!match) {
        this.sectorError.set(true);
        return;
      }
      const fallbackName = this.markerName() || zone.name;
      const names = { zone: match.zone || fallbackName, sector: match.sector || fallbackName };
      const color = match.sectorId === zone.zoneId ? zone.color : this.normalizeZoneColor(match.sectorColor || match.zoneColor, zone.color);
      await this.openTickets(vehicle, center, match.zoneId > 0 ? match.zoneId : zone.zoneId, match.sectorId, names, color);
    } catch (error) {
      if (requestVersion === this.sectorRequestVersion) {
        this.sectorResponseError.set(error);
        this.sectorError.set(true);
      }
    } finally {
      if (requestVersion === this.sectorRequestVersion) this.sectorResolving.set(false);
    }
  }

  private openTickets(
    vehicle: Vehicle,
    center: MapPoint,
    zoneId: number,
    sectorId: number,
    names: { zone: string; sector: string },
    color: string,
  ): Promise<boolean> {
    this.store.startNewParking(vehicle.id, vehicle.plate);
    this.store.update({
      city: this.selected.id,
      cityId: String(this.selected.contractId),
      cityName: this.selected.nombre,
      plate: vehicle.plate,
      vehicleId: vehicle.id,
      zoneId: String(zoneId),
      zoneName: names.zone,
      sectorId: String(sectorId),
      sectorName: names.sector,
      street: '',
      sectorColor: color,
      latitude: center.lat.toFixed(7),
      longitude: center.lng.toFixed(7),
    });
    return this.router.navigate(['/app/parking/tickets'], {
      queryParams: {
        selectionOrigin: 'map',
        city: this.selected.id,
        cityName: this.selected.nombre,
        cityId: this.selected.contractId,
        plate: vehicle.plate,
        vehicleId: vehicle.id,
        zoneId,
        zone: names.zone,
        sectorId,
        sector: names.sector,
        street: '',
        sectorColor: color,
        latitude: center.lat.toFixed(7),
        longitude: center.lng.toFixed(7),
      },
    });
  }

  private cityPoint(city: ParkingMunicipio): L.LatLngTuple | null {
    const coordinates = this.citiesService.coordinatesFor(city);
    return coordinates ? [coordinates.latitude, coordinates.longitude] : null;
  }

  private initialPoints(): L.LatLngTuple[] {
    const cities = this.cityChosen ? [this.selected] : this.cities;
    return cities.map((city) => this.cityPoint(city)).filter((point) => point !== null);
  }

  private initializeLeafletMap(points: L.LatLngTuple[]): void {
    this.leafletMap = L.map(this.mapContainer.nativeElement, { zoomControl: false, zoomSnap: 0.25 });
    if (this.cityChosen) this.frameCity(this.selected);
    else this.leafletMap.fitBounds(L.latLngBounds(points), { padding: [OVERVIEW_PADDING, OVERVIEW_PADDING], maxZoom: ZONES_ZOOM - 1 });
    this.leafletMap.on('movestart', () => this.handleMapMoveStart());
    this.leafletMap.on('dragstart', () => this.geolocation.pause());
    this.leafletZoom = L.control.zoom({ position: 'topright' }).addTo(this.leafletMap);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.leafletMap);
    this.leafletMap.on('moveend', () => this.handleMapMoveEnd());
  }

  private initializeGoogleMap(googleMaps: typeof google.maps, points: L.LatLngTuple[]): void {
    const [lat, lng] = points[0];
    this.googleMap = new googleMaps.Map(this.mapContainer.nativeElement, {
      center: { lat, lng },
      zoom: CITY_ZOOM,
      backgroundColor: readDesignToken('--color-map-base'),
      styles: createGoogleMapStyle(),
      zoomControl: true,
      zoomControlOptions: { position: googleMaps.ControlPosition.RIGHT_TOP },
      streetViewControl: false,
      mapTypeControl: false,
      fullscreenControl: false,
    });
    this.googleMap.addListener('dragstart', () => {
      this.geolocation.pause();
      this.handleMapMoveStart();
    });
    this.googleMap.addListener('center_changed', () => this.handleMapMoveStart());
    if (this.cityChosen) this.frameCity(this.selected);
    else {
      const bounds = new googleMaps.LatLngBounds();
      points.forEach(([pointLat, pointLng]) => bounds.extend({ lat: pointLat, lng: pointLng }));
      this.googleMap.fitBounds(bounds, OVERVIEW_PADDING);
    }
    this.googleMap.addListener('idle', () => this.handleMapMoveEnd());
  }

  private mapZoom(): number | undefined {
    return this.leafletMap?.getZoom() ?? this.googleMap?.getZoom();
  }

  private mapCenter(): MapPoint | null {
    const leafletCenter = this.leafletMap?.containerPointToLatLng(this.leafletMap.getSize().divideBy(2));
    if (leafletCenter) return { lat: leafletCenter.lat, lng: leafletCenter.lng };
    const googleCenter = this.googleMap?.getCenter();
    return googleCenter ? { lat: googleCenter.lat(), lng: googleCenter.lng() } : null;
  }

  private handleMapMoveStart(): void {
    if (this.mapMoving()) return;
    this.mapMoving.set(true);
    this.cancelLocalityLookup();
    this.sectorRequestVersion++;
    this.selectedPoint = undefined;
    const zone = this.selectedZone();
    if (zone) this.setZoneStyle(zone, false);
    this.selectedZone.set(null);
    this.sectorResolving.set(false);
    this.sectorError.set(false);
  }

  private handleMapMoveEnd(): void {
    this.mapMoving.set(false);
    this.followCityAtMapCenter();
    this.selectZoneAtMapCenter();
  }

  private showCityMarkers(visible: boolean): void {
    if (!visible) {
      this.leafletCityMarkers?.remove();
      this.leafletCityMarkers = undefined;
      this.googleCityMarkers.forEach((marker) => marker.setMap(null));
      this.googleCityMarkers = [];
      return;
    }
    if (this.leafletCityMarkers || this.googleCityMarkers.length) return;
    const color = () => readDesignToken('--color-primary');
    const markers: L.CircleMarker[] = [];
    for (const city of this.cities) {
      const point = this.cityPoint(city);
      if (!point) continue;
      if (this.leafletMap) {
        const marker = L.circleMarker(point, {
          radius: 11,
          color: color(),
          opacity: 0.6,
          weight: 6,
          fillColor: color(),
          fillOpacity: 1,
          className: 'city-marker',
        });
        marker.bindTooltip(city.nombre).on('click', () => this.selectCityMarker(city));
        markers.push(marker);
      } else if (this.googleMap) {
        const marker = new google.maps.Marker({
          map: this.googleMap,
          position: { lat: point[0], lng: point[1] },
          title: city.nombre,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 11,
            fillColor: color(),
            fillOpacity: 1,
            strokeColor: color(),
            strokeOpacity: 0.6,
            strokeWeight: 6,
          },
        });
        marker.addListener('click', () => this.selectCityMarker(city));
        this.googleCityMarkers.push(marker);
      }
    }
    if (this.leafletMap) this.leafletCityMarkers = L.layerGroup(markers).addTo(this.leafletMap);
  }

  private selectCityMarker(city: ParkingMunicipio): void {
    if (!this.cityPoint(city)) return;
    this.geolocation.pause();
    this.locationSettings.browseContract(city.contractId);
    this.showCity(city);
    this.frameCity(city);
  }

  private frameCity(city: ParkingMunicipio): void {
    const point = this.cityPoint(city);
    const { bounds } = city;
    if (bounds && this.leafletMap) {
      const area = L.latLngBounds([bounds.south, bounds.west], [bounds.north, bounds.east]);
      const zoom = this.leafletMap.getBoundsZoom(area, false, L.point(CITY_PADDING * 2, CITY_PADDING * 2));
      this.leafletMap.setView(area.getCenter(), Math.max(zoom, ZONES_ZOOM));
    } else if (bounds) {
      this.googleMap?.fitBounds(bounds, CITY_PADDING);
    } else if (point && this.leafletMap) {
      this.leafletMap.setView(point, CITY_ZOOM);
    } else if (point) {
      this.googleMap?.setCenter({ lat: point[0], lng: point[1] });
      this.googleMap?.setZoom(CITY_ZOOM);
    }
  }

  private followCityAtMapCenter(): void {
    const center = this.cities.length ? this.mapCenter() : null;
    if (!center) return;
    const overview = (this.mapZoom() ?? ZONES_ZOOM) < ZONES_ZOOM;
    this.overview.set(overview);
    this.showCityMarkers(overview);
    if (overview) {
      this.leaveCity();
      return;
    }
    const city = this.citiesService.cityAt(center, this.cities);
    if (city) {
      this.showCity(city);
      return;
    }
    this.leaveCity();
    this.localityTimer = setTimeout(() => void this.lookUpLocality(center), LOCALITY_DEBOUNCE_MS);
  }

  private showCity(city: ParkingMunicipio): void {
    this.localityName.set('');
    if (city.contractId === this.selected.contractId) return;
    this.clearZones();
    this.selectedState.set(city);
    if (this.locationSettings.browsedContractId() !== undefined) this.locationSettings.browseContract(city.contractId);
    void this.loadRealZones();
  }

  private leaveCity(): void {
    this.localityName.set('');
    if (!this.selected.id) return;
    this.zonesVersion++;
    this.clearZones();
    this.selectedState.set(EMPTY_CITY);
    this.zonesLoading.set(false);
  }

  private cancelLocalityLookup(): void {
    this.localityVersion++;
    clearTimeout(this.localityTimer);
  }

  private async lookUpLocality(center: MapPoint): Promise<void> {
    const version = ++this.localityVersion;
    const language = this.translationService.currentLang$();
    const name = await this.localities.nameAt(center, language === 'uk' ? 'en' : language);
    if (!name || version !== this.localityVersion || this.destroyed) return;
    const city = this.cities.find((item) => item.nombre.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (city) this.showCity(city);
    else this.localityName.set(name);
  }

  private clearZones(): void {
    this.selectedZone.set(null);
    this.markerZone.set(null);
    this.selectedPoint = undefined;
    this.zoneLayer?.remove();
    this.zoneLayer = undefined;
    for (const zone of this.zones) {
      if (!zone.googleLayer) continue;
      google.maps.event.clearInstanceListeners(zone.googleLayer);
      zone.googleLayer.setMap(null);
    }
    this.zones.length = 0;
  }

  private async loadRealZones(): Promise<void> {
    const contractId = this.selected.contractId;
    if (!(contractId > 0)) return;
    const version = ++this.zonesVersion;
    const stored = this.stretches.cached(contractId);
    this.zonesLoading.set(!stored);
    try {
      if (stored) this.renderZones(stored);
      const data = await this.stretches.load(contractId);
      if (version !== this.zonesVersion) return;
      if (!data) throw new Error('QueryMapStretchesAPI no devolvió KML');
      if (data === stored) return;
      this.clearZones();
      this.renderZones(data);
    } catch (error) {
      if (version !== this.zonesVersion || stored) return;
      this.mapResponseError.set(error);
      this.mapError.set(true);
    } finally {
      if (version === this.zonesVersion) this.zonesLoading.set(false);
    }
  }

  private renderZones(kml: string): void {
    const xml = new DOMParser().parseFromString(kml, 'application/xml');
    const leafletLayers: L.Polygon[] = [];
    let renderedZones = 0;
    for (const placemark of Array.from(xml.getElementsByTagName('Placemark'))) {
      const name = this.sectorName(placemark);
      const color = this.normalizeZoneColor(
        placemark.querySelector('ExtendedData zoneColor')?.textContent,
        this.kmlStyleColor(xml, placemark) ?? readDesignToken('--color-map-zone-fallback').slice(1),
      );
      const zoneId = Number(placemark.querySelector('ExtendedData zoneId')?.textContent?.trim()) || 0;
      const localizedNames = placemark
        .querySelector('ExtendedData zoneName')
        ?.textContent?.split(';')
        .map((value) => value.trim());
      for (const polygon of Array.from(placemark.getElementsByTagName('Polygon'))) {
        const coordinates = polygon.getElementsByTagName('coordinates')[0]?.textContent;
        if (!coordinates) continue;
        const points = coordinates
          .trim()
          .split(/\s+/)
          .map((value) => {
            const [lng, lat] = value.split(',').map(Number);
            return [lat, lng] as L.LatLngTuple;
          })
          .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
        if (points.length < 3) continue;
        const zone: MapParkingZone = {
          zoneId,
          name,
          localizedNames,
          color,
          points,
        };
        if (this.leafletMap) {
          zone.leafletLayer = L.polygon(points, {
            color: `#${color}`,
            fillColor: `#${color}`,
            fillOpacity: 0.4,
            weight: 2,
            smoothFactor: 0,
          });
          zone.leafletLayer.on('click', (event: L.LeafletMouseEvent) => {
            const map = this.leafletMap;
            if (!map) return;
            const zoom = Math.min(map.getBoundsZoom(L.latLngBounds(points), false, L.point(32, 32)), map.getMaxZoom());
            map.setView(event.latlng, Math.max(zoom, map.getZoom()));
          });
          leafletLayers.push(zone.leafletLayer);
        } else if (this.googleMap) {
          const path = points.map(([lat, lng]) => ({ lat, lng }));
          zone.googleLayer = new google.maps.Polygon({
            map: this.googleMap,
            paths: path,
            strokeColor: `#${color}`,
            strokeWeight: 2,
            fillColor: `#${color}`,
            fillOpacity: 0.4,
          });
          zone.googleLayer.addListener('click', (event: google.maps.PolyMouseEvent) => {
            const map = this.googleMap;
            if (!map || !event.latLng) return;
            const target = event.latLng;
            const bounds = new google.maps.LatLngBounds();
            path.forEach((vertex) => bounds.extend(vertex));
            map.fitBounds(bounds, 32);
            google.maps.event.addListenerOnce(map, 'idle', () => map.setCenter(target));
          });
        }
        this.zones.push(zone);
        renderedZones += 1;
      }
    }
    if (this.leafletMap) this.zoneLayer = L.featureGroup(leafletLayers).addTo(this.leafletMap);
    if (renderedZones) {
      // The city coordinates are the authoritative initial viewport. Fitting the
      // union of all polygons here moves the map after it has already been
      // initialized and makes the map center depend on the distribution of zones.
      this.selectZoneAtMapCenter();
    }
  }

  private selectZoneAtMapCenter(): void {
    const center = this.mapCenter();
    if (!center || this.mapMoving() || !this.zones.length) return;
    const map = this.leafletMap;
    // Leaflet draws straight segments between rounded layer pixels. Test those same
    // segments against the center pixel so the selected area matches what is visible.
    const project = map ? (vertex: L.LatLngTuple) => map.latLngToLayerPoint(vertex) : ([lat, lng]: L.LatLngTuple) => L.point(lng, lat);
    const target = map ? map.containerPointToLayerPoint(map.getSize().divideBy(2)) : project([center.lat, center.lng]);
    this.selectZone(this.zones.find((zone) => this.containsPoint(target, zone.points, project)) ?? null, center);
  }

  private selectZone(zone: MapParkingZone | null, center: MapPoint): void {
    const previousZone = this.selectedZone();
    if (zone && zone === previousZone) {
      this.selectedPoint = center;
      return;
    }
    this.sectorRequestVersion++;
    this.selectedPoint = zone ? center : undefined;
    this.selectedZone.set(zone);
    this.markerZone.set(zone);
    this.sectorError.set(false);
    this.sectorResponseError.set(null);
    this.sectorResolving.set(false);
    if (previousZone) this.setZoneStyle(previousZone, false);
    if (zone) this.setZoneStyle(zone, true);
  }

  private setZoneStyle(zone: MapParkingZone, highlighted: boolean): void {
    zone.leafletLayer?.setStyle({ weight: highlighted ? 4 : 2, fillOpacity: 0.4 });
    if (highlighted) zone.leafletLayer?.bringToFront();
    zone.googleLayer?.setOptions({
      strokeWeight: highlighted ? 4 : 2,
      fillOpacity: 0.4,
      zIndex: highlighted ? 2 : 1,
    });
  }

  private kmlStyleColor(xml: Document, placemark: Element): string | null {
    const styleId = placemark.querySelector('styleUrl')?.textContent?.trim().replace(/^#/, '');
    if (!styleId) return null;
    const byId = (id: string) => Array.from(xml.querySelectorAll('Style, StyleMap')).find((node) => node.getAttribute('id') === id);
    let node = byId(styleId);
    if (node?.tagName === 'StyleMap') {
      const normal = Array.from(node.querySelectorAll('Pair')).find((pair) => pair.querySelector('key')?.textContent?.trim() === 'normal');
      node = byId(normal?.querySelector('styleUrl')?.textContent?.trim().replace(/^#/, '') ?? '');
    }
    const abgr = node?.querySelector('LineStyle color')?.textContent?.trim();
    return abgr && /^[0-9a-f]{8}$/i.test(abgr) ? `${abgr.slice(6, 8)}${abgr.slice(4, 6)}${abgr.slice(2, 4)}` : null;
  }

  private normalizeZoneColor(value: string | null | undefined, fallback: string): string {
    const color = value?.trim().replace(/^#/, '');
    return color && /^[0-9a-f]{6}$/i.test(color) ? color : fallback;
  }

  private containsPoint(point: L.Point, polygon: L.LatLngTuple[], project: (vertex: L.LatLngTuple) => L.Point): boolean {
    let inside = false;
    let previous = project(polygon[polygon.length - 1]);
    for (const vertex of polygon) {
      const current = project(vertex);
      if (
        current.y > point.y !== previous.y > point.y &&
        point.x < ((previous.x - current.x) * (point.y - current.y)) / (previous.y - current.y) + current.x
      )
        inside = !inside;
      previous = current;
    }
    return inside;
  }

  private sectorName(placemark: Element): string {
    const placemarkName = this.directChildText(placemark, 'name');
    const label = placemarkName.match(/^(.*?)(?:\s\((.*?)\))?(?:\s*(#.*))?$/)?.[1]?.trim() ?? placemarkName;
    const folder = placemark.parentElement?.tagName === 'Folder' ? this.directChildText(placemark.parentElement, 'name') : '';
    const sector = folder ? `${folder} - ${label}` : label;
    return sector || this.translationService.translate('parking.map.defaultZoneName');
  }

  private directChildText(element: Element, tagName: string): string {
    return (
      Array.from(element.children)
        .find((child) => child.tagName === tagName)
        ?.textContent?.trim() ?? ''
    );
  }
}

const EMPTY_CITY: ParkingMunicipio = {
  id: '',
  nombre: '',
  provincia: '',
  zonas: 0,
  imagen: '',
  contractId: 0,
  description1: '',
  address: '',
  email: '',
  imagePath: '',
  longitude: 0,
  latitude: 0,
  phone: '',
  radius: '',
  zones: [],
};

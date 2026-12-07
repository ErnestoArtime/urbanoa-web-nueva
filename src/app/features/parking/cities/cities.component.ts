import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import { ParkingFlowStore } from '../parking-flow.store';
import { CitiesService, ParkingMunicipio } from '../../../core/services/cities.service';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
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

@Component({
  selector: 'app-parking-cities',
  imports: [OpsErrorModalComponent, AppIconComponent, TranslatePipe, LoaderComponent],
  template: `
    <div class="page">
      <app-loader
        [visible]="dataSource() === 'loading'"
        [message]="'parking.cities.loading' | translate"
        imageSrc="/assets/brand/login-logo.jpg"
      />
      <h1 class="page-title">{{ 'parking.selectMunicipio' | translate }}</h1>
      @if (dataSource() === 'error') {
        <app-ops-error-modal [error]="requestError()" fallbackKey="parking.cities.loadError" />
      }
      @if (dataSource() === 'error' || partialCities()) {
        <div class="data-notice" role="status">
          @if (partialCities()) {
            <span>{{ 'parking.cities.partialLoadError' | translate }}</span>
          }
          <button type="button" class="btn btn-secondary btn-sm" (click)="loadCities(true)">{{ 'common.retry' | translate }}</button>
        </div>
      }
      <div class="municipio-toolbar">
        <label class="municipio-search">
          <app-icon name="searchBlack24" [size]="20" [stroke]="false" />
          <input
            type="search"
            [placeholder]="'parking.cities.searchPlaceholder' | translate"
            [value]="search()"
            (input)="updateSearch($event)"
          />
        </label>
        @if (selected().id) {
          <p class="municipio-selected" aria-live="polite">
            <span>{{ 'parking.cities.selected' | translate }}</span>
            <strong>{{ selected().nombre }}</strong>
          </p>
        }
      </div>
      <div class="municipios-layout mt-2">
        <div class="municipios-panel">
          <div class="municipios-grid">
            @for (m of filteredMunicipios(); track m.id) {
              <button type="button" class="municipio-card" [class.active]="selected().id === m.id" (click)="selectCity(m)">
                <div class="municipio-img">
                  @if (m.imagePath || m.imagen) {
                    <img
                      loading="lazy"
                      decoding="async"
                      [src]="m.imagePath || 'assets/municipios/' + m.imagen"
                      [alt]="'parking.cities.viewOf' | translate: { name: m.nombre }"
                    />
                  }
                  <span class="municipio-map-label">{{ m.nombre }}</span>
                </div>
                <div class="municipio-body">
                  <p class="municipio-name">{{ m.nombre }}</p>
                  <p class="municipio-provincia">{{ m.provincia }}</p>
                </div>
              </button>
            } @empty {
              <p class="empty-result">{{ 'parking.cities.empty' | translate }}</p>
            }
          </div>
        </div>
      </div>
    </div>
  `,
  styleUrl: './cities.component.css',
  standalone: true,
})
export class ParkingCitiesComponent implements OnInit {
  readonly requestError = signal<unknown>(null);
  private readonly locationSettings = inject(LocationSettingsService);
  private readonly citiesService = inject(CitiesService);
  readonly flowStore = inject(ParkingFlowStore);
  readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  get vehicleId(): string {
    return this.flowStore.vm().vehicleId ?? this.route.snapshot.queryParamMap.get('vehicleId') ?? '';
  }
  get vehiclePlate(): string {
    return this.flowStore.vm().plate ?? this.route.snapshot.queryParamMap.get('plate') ?? '';
  }
  readonly municipios = signal<ParkingMunicipio[]>([]);
  readonly selected = signal(this.defaultCity());
  readonly dataSource = signal<'loading' | 'remote' | 'error'>('loading');
  readonly partialCities = computed(() => !!this.citiesService.failedContractIds?.().length);

  async ngOnInit(): Promise<void> {
    await this.loadCities();
  }

  async loadCities(force = false): Promise<void> {
    this.requestError.set(null);
    this.dataSource.set('loading');
    try {
      const result = await this.citiesService.getCities(force);
      this.municipios.set(this.citiesService.selectableCities(result.data));
      this.dataSource.set('remote');
      this.selected.set(this.municipios().find((city) => city.id === this.selected().id) ?? this.defaultCity());
    } catch (error) {
      this.requestError.set(error);
      this.municipios.set([]);
      this.dataSource.set('error');
    }
  }

  selectCity(city: ParkingMunicipio): void {
    this.selected.set(city);
    this.locationSettings.browseContract(city.contractId);
    this.flowStore.update({ city: city.id, cityId: String(city.contractId), cityName: city.nombre });
    void this.router.navigate(['/app/parking'], {
      queryParams: {
        city: city.id,
        cityId: city.contractId,
        cityName: city.nombre,
        vehicleId: this.vehicleId,
        plate: this.vehiclePlate,
      },
    });
  }

  private currentCityMatch(): ParkingMunicipio | null {
    const params = this.route.snapshot.queryParamMap;
    const store = this.flowStore.vm();
    const id = params.get('city') ?? params.get('municipio') ?? store.city ?? '';
    const contractId = params.get('cityId') ?? store.cityId ?? '';
    const name = params.get('cityName') ?? store.cityName ?? '';
    if (!id && !contractId && !name) return null;
    return (
      this.municipios().find(
        (m) => (id && m.id === id) || (contractId && String(m.contractId) === contractId) || (name && m.nombre === name),
      ) ?? null
    );
  }

  private defaultCity(): ParkingMunicipio {
    const current = this.currentCityMatch();
    if (current) return current;
    return this.municipios().find((m) => m.contractId === this.locationSettings.browsedContractId()) ?? EMPTY_CITY;
  }

  readonly search = signal('');
  readonly filteredMunicipios = computed(() => {
    const query = this.search().trim().toLocaleLowerCase('es');
    if (!query) return this.municipios();
    return this.municipios().filter((municipio) => `${municipio.nombre} ${municipio.provincia}`.toLocaleLowerCase('es').includes(query));
  });

  updateSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }
}

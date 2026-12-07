import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { CitiesService } from '../../../core/services/cities.service';
import { LocationSettingsService } from '../../../core/services/location-settings.service';
import { TranslationService } from '../../../core/services/translation.service';
import { ParkingFlowStore } from '../parking-flow.store';
import { ParkingCitiesComponent } from './cities.component';

describe('ParkingCitiesComponent', () => {
  const cities = [
    { id: 'arrasate', nombre: 'Arrasate', provincia: '', contractId: 61, imagen: '', imagePath: '' },
    { id: 'durango', nombre: 'Durango', provincia: '', contractId: 1, imagen: '', imagePath: '' },
  ];

  const browseContract = jasmine.createSpy('browseContract');

  it('opens the map of a municipality as soon as it is tapped, like the APK', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ plate: 'TTT12345', vehicleId: '7' }) } },
        },
        { provide: CitiesService, useValue: { getCities: async () => ({ data: cities }), selectableCities: () => cities } },
        { provide: LocationSettingsService, useValue: { browsedContractId: () => undefined, browseContract } },
        { provide: ParkingFlowStore, useValue: { vm: signal({}), update: jasmine.createSpy('update') } },
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
      ],
    });
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const fixture = TestBed.createComponent(ParkingCitiesComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.municipio-card');
    cards[1].click();

    expect(browseContract).toHaveBeenCalledOnceWith(1);

    expect(navigate).toHaveBeenCalledOnceWith(['/app/parking'], {
      queryParams: { city: 'durango', cityId: 1, cityName: 'Durango', vehicleId: '7', plate: 'TTT12345' },
    });
    expect((fixture.nativeElement as HTMLElement).querySelector('.sticky-actions')).toBeNull();
  });
});

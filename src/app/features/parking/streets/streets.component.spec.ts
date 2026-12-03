import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { CitiesService } from '../../../core/services/cities.service';
import { StreetsService } from '../../../core/services/streets.service';
import { TranslationService } from '../../../core/services/translation.service';
import { ParkingStreetsComponent } from './streets.component';

describe('ParkingStreetsComponent back navigation', () => {
  it('returns to municipalities while preserving the selected city and vehicle', async () => {
    TestBed.configureTestingModule({
      imports: [ParkingStreetsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({ city: 'zarautz', cityName: 'Zarautz', plate: 'PKJ321', vehicleId: 'vehicle-1' }),
            },
          },
        },
        { provide: CitiesService, useValue: { contractIdFor: () => 3 } },
        { provide: StreetsService, useValue: { getStreets: async () => ({ data: [] }) } },
        { provide: TranslationService, useValue: { translate: (key: string) => key, currentLang$: () => 'es' } },
      ],
    });
    const fixture = TestBed.createComponent(ParkingStreetsComponent);
    await fixture.whenStable();
    const link = fixture.nativeElement.querySelector('.back-btn') as HTMLAnchorElement;
    expect(link.pathname).toBe('/app/parking/cities');
    const query = new URL(link.href).searchParams;
    expect(query.get('city')).toBe('zarautz');
    expect(query.get('vehicleId')).toBe('vehicle-1');
    expect(query.get('plate')).toBe('PKJ321');
    expect(fixture.componentInstance.streetParams({ id: 1, name: 'Calle', zoneId: 2, zoneDescription: 'Azul' })['selectionOrigin']).toBe(
      'streets',
    );
  });

  it('sorts streets alphabetically ignoring case and accents', async () => {
    TestBed.configureTestingModule({
      imports: [ParkingStreetsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ city: 'zarautz', cityName: 'Zarautz', origin: 'map' }) } },
        },
        { provide: CitiesService, useValue: { contractIdFor: () => 3 } },
        {
          provide: StreetsService,
          useValue: {
            getStreets: async () => ({
              data: [
                { id: 1, name: 'Zumalakarregi', zoneId: 1, zoneDescription: 'Azul' },
                { id: 2, name: 'álava', zoneId: 1, zoneDescription: 'Azul' },
                { id: 3, name: 'Calle 10', zoneId: 1, zoneDescription: 'Azul' },
                { id: 4, name: 'Calle 2', zoneId: 1, zoneDescription: 'Azul' },
                { id: 5, name: 'Bidebarrieta', zoneId: 1, zoneDescription: 'Azul' },
              ],
            }),
          },
        },
        { provide: TranslationService, useValue: { translate: (key: string) => key, currentLang$: () => 'es' } },
      ],
    });
    const fixture = TestBed.createComponent(ParkingStreetsComponent);
    await fixture.whenStable();
    const component = fixture.componentInstance;
    expect(component.filteredStreets().map((street) => street.name)).toEqual([
      'álava',
      'Bidebarrieta',
      'Calle 2',
      'Calle 10',
      'Zumalakarregi',
    ]);
    expect(component.backRoute).toBe('/app/parking');
    component.search.set('azul');
    expect(component.filteredStreets()).toEqual([]);
  });
});

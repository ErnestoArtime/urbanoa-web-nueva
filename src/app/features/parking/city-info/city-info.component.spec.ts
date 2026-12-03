import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { CitiesService } from '../../../core/services/cities.service';
import { TranslationService } from '../../../core/services/translation.service';
import { ParkingCityInfoComponent } from './city-info.component';

describe('ParkingCityInfoComponent', () => {
  it('shows email, phone and address without zone information', async () => {
    TestBed.configureTestingModule({
      imports: [ParkingCityInfoComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ city: 'zarautz' }) } } },
        {
          provide: CitiesService,
          useValue: {
            getCities: async () => ({
              data: [{ id: 'zarautz', contractId: 3, nombre: 'Zarautz', phone: '943000000', email: 'info@zarautz.eus', address: 'Kale 1' }],
            }),
          },
        },
        { provide: TranslationService, useValue: { translate: (key: string) => key, currentLang$: () => 'es' } },
      ],
    });
    const fixture = TestBed.createComponent(ParkingCityInfoComponent);
    await fixture.componentInstance.ngOnInit();
    fixture.detectChanges();
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.contact-row')) as HTMLAnchorElement[];
    expect(rows.map((row) => row.getAttribute('href'))).toContain('mailto:info@zarautz.eus');
    expect(rows.length).toBe(3);
  });
});

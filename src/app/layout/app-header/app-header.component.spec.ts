import { Location } from '@angular/common';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer, Router } from '@angular/router';
import { TranslationService } from '../../core/services/translation.service';
import { AppHeaderComponent } from './app-header.component';

describe('AppHeaderComponent', () => {
  const serializer = new DefaultUrlSerializer();
  const router = {
    url: '',
    parseUrl: (url: string) => serializer.parse(url),
    navigate: jasmine.createSpy('navigate').and.resolveTo(true),
  };
  const location = { back: jasmine.createSpy('back') };

  const goBackFrom = (url: string): void => {
    router.url = url;
    TestBed.createComponent(AppHeaderComponent).componentInstance.goBack();
  };

  beforeEach(() => {
    router.navigate.calls.reset();
    location.back.calls.reset();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: router },
        { provide: Location, useValue: location },
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
      ],
    });
  });

  it('goes from the municipality list to the map instead of replaying history', () => {
    goBackFrom('/app/parking/cities?city=durango&cityId=1&cityName=Durango&plate=TTT12345&vehicleId=7');

    expect(location.back).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/app/parking'], {
      queryParams: { city: 'durango', cityId: '1', cityName: 'Durango', plate: 'TTT12345', vehicleId: '7' },
    });
  });

  it('goes from the streets list to the municipality list', () => {
    goBackFrom('/app/parking/streets?cityId=1&cityName=Durango');

    expect(router.navigate.calls.mostRecent().args[0]).toEqual(['/app/parking/cities']);
  });

  it('keeps browser history for screens without a fixed parent', () => {
    goBackFrom('/app/account/profile');

    expect(location.back).toHaveBeenCalledTimes(1);
  });
});

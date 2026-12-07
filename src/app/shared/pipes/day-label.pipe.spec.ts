import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '../../core/services/translation.service';
import { DayLabelPipe } from './day-label.pipe';

describe('DayLabelPipe', () => {
  it('translates relative labels and leaves calendar dates untouched', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: TranslationService, useValue: { translate: () => 'Hoy' } }],
    });
    const pipe = TestBed.runInInjectionContext(() => new DayLabelPipe());
    expect(pipe.transform('ops.today')).toBe('Hoy');
    expect(pipe.transform('09/12/2026')).toBe('09/12/2026');
  });
});

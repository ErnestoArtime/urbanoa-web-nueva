import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslationService } from '../../core/services/translation.service';

@Pipe({ name: 'dayLabel', pure: false })
export class DayLabelPipe implements PipeTransform {
  private readonly translationService = inject(TranslationService);

  transform(label: string): string {
    return label.startsWith('ops.') ? this.translationService.translate(label) : label;
  }
}

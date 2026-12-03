import { Component, input, model } from '@angular/core';
import type { Municipio } from '../../models/municipio';

@Component({
  selector: 'app-city-list',
  template: `
    @for (city of cities(); track city.id) {
      <button
        type="button"
        class="city-option"
        [class.selected]="selected()?.id === city.id"
        [attr.aria-pressed]="selected()?.id === city.id"
        [disabled]="disabled()"
        (click)="selected.set(city)"
      >
        <span>{{ city.nombre }}</span
        ><small>{{ city.provincia }}</small>
      </button>
    }
  `,
  styleUrl: './city-list.component.css',
})
export class CityListComponent {
  readonly cities = input.required<readonly Municipio[]>();
  readonly selected = model.required<Municipio | null>();
  readonly disabled = input(false);
}

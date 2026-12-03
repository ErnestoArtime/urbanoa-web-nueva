import { computed, inject, Injectable, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { VehicleService } from '../../core/services/vehicle.service';
import type { Vehicle } from '../../shared/models/vehicle';
import { ParkingFlowStore } from './parking-flow.store';

@Injectable({ providedIn: 'root' })
export class ParkingVehiclePickerService {
  private readonly router = inject(Router);
  private readonly store = inject(ParkingFlowStore);
  private readonly vehicleService = inject(VehicleService);

  readonly vehicles = computed(() => this.vehicleService.vehicles());
  readonly open = signal(false);
  readonly canChange = computed(() => this.vehicles().length > 1);

  toggle(): void {
    if (this.canChange()) this.open.update((open) => !open);
  }

  close(): void {
    this.open.set(false);
  }

  select(vehicle: Vehicle, returnToTickets: boolean, route?: ActivatedRoute): void {
    this.open.set(false);
    if (!this.canChange() || !this.store.selectVehicle(vehicle.id, vehicle.plate)) return;

    const current = this.router.parseUrl(this.router.url).queryParams as Record<string, string>;
    const queryParams = { ...current, ...this.store.toQueryParams() };
    void this.router.navigate(returnToTickets ? ['/app/parking/tickets'] : [], {
      relativeTo: returnToTickets ? undefined : route,
      queryParams,
    });
  }
}

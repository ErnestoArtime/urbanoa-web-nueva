import { computed, Injectable, inject, signal } from '@angular/core';
import { OperationsService } from './operations.service';
import { VehicleService } from './vehicle.service';
import { WalletService } from './wallet.service';
import { UserService } from './user.service';
import { OpsSessionService } from '../api/ops-session.service';

@Injectable({ providedIn: 'root' })
export class DashboardApiService {
  private readonly operations = inject(OperationsService);
  private readonly vehiclesService = inject(VehicleService);
  private readonly wallet = inject(WalletService);
  private readonly userService = inject(UserService);
  private readonly opsSession = inject(OpsSessionService);
  readonly source = signal<'idle' | 'remote' | 'error'>('idle');
  readonly activeParkings = this.operations.activeParkings;
  readonly recentOperations = this.operations.operations;
  readonly vehicles = this.vehiclesService.vehicles;
  readonly balance = this.wallet.balance;
  readonly profileProgress = computed(() => {
    const user = this.userService.user();
    const values = [
      user.name,
      user.surname,
      user.email,
      user.nif,
      user.phone,
      user.address.street,
      user.address.city,
      user.address.postalCode,
    ];
    return Math.round((values.filter(Boolean).length / values.length) * 100);
  });

  async load(): Promise<void> {
    const sessionToken = this.opsSession.token();
    if (!sessionToken) return;
    await Promise.allSettled([
      this.operations.load(undefined, undefined, undefined, { reuseRecent: true }),
      this.vehiclesService.load({ reuseRecent: true }),
      this.wallet.load({ reuseRecent: true }),
      this.userService.load({ reuseRecent: true }),
    ]);
    if (this.opsSession.token() !== sessionToken) return;
    const coreRemote =
      this.operations.source() === 'remote' &&
      this.vehiclesService.source() === 'remote' &&
      this.wallet.source() === 'remote' &&
      this.userService.source() === 'remote';
    this.source.set(coreRemote ? 'remote' : 'error');
    void this.operations.loadDashboardParkingStatuses(this.vehiclesService.vehicles());
  }
}

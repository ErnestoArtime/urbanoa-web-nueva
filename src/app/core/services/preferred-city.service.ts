import { inject, Injectable } from '@angular/core';
import { CitiesService } from './cities.service';
import { LocationSettingsService } from './location-settings.service';
import { UserService } from './user.service';

@Injectable({ providedIn: 'root' })
export class PreferredCityService {
  private readonly cities = inject(CitiesService);
  private readonly location = inject(LocationSettingsService);
  private readonly user = inject(UserService);

  async save(id: string, name: string): Promise<{ syncError: unknown }> {
    const contractId = this.cities.contractIdFor(id);
    this.location.setPreferredCity(id, name, contractId, true);
    const savedSettings = this.location.settings();

    // Keep the local choice pending if OPS cannot confirm this specific selection.
    try {
      const result = await this.user.updatePreferredContract(contractId);
      if (!result.success) return { syncError: this.user.lastError() };
      this.location.confirmPreferredCitySync(savedSettings);
      return { syncError: null };
    } catch (error) {
      return { syncError: error };
    }
  }
}

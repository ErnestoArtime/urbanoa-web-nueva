import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { OperationsService } from '../../core/services/operations.service';
import { VehicleService } from '../../core/services/vehicle.service';
import { LoaderComponent } from '../../shared/components/loader/loader.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-entry',
  imports: [LoaderComponent, TranslatePipe],
  template: `<app-loader [visible]="true" [message]="'common.loading' | translate" imageSrc="/assets/brand/login-logo.jpg" />`,
})
export class AppEntryComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly operationsService = inject(OperationsService);
  private readonly vehicleService = inject(VehicleService);

  async ngOnInit(): Promise<void> {
    await Promise.all([this.operationsService.load(), this.vehicleService.load()]);
    void this.router.navigate(['/app/parking'], { replaceUrl: true });
  }
}

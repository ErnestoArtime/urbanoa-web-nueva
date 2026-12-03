import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { parkingSelectionFromParams, ParkingFlowStore } from './parking-flow.store';

type ParkingFlowStep = 'location' | 'ticket' | 'time' | 'confirm' | 'success';

function isAllowed(step: ParkingFlowStep, store: ParkingFlowStore): boolean {
  switch (step) {
    case 'location':
      return true;
    case 'ticket':
      return store.hasLocationData();
    case 'time':
      return store.hasLocationData() && store.hasTicketData();
    case 'confirm':
      return store.canConfirm();
    case 'success':
      return store.canConfirm();
  }
}

function makeGuard(step: ParkingFlowStep): CanActivateFn {
  return (route) => {
    const store = inject(ParkingFlowStore);
    const router = inject(Router);
    if (route.queryParamMap.keys.length) store.update(parkingSelectionFromParams(route.queryParamMap));

    if (isAllowed(step, store)) return true;
    return router.createUrlTree(['/app/parking'], { queryParams: { flowError: 'missingData' } });
  };
}

export const canAccessParkingLocationStep = makeGuard('location');
export const canAccessParkingTicketStep = makeGuard('ticket');
export const canAccessParkingTimeStep = makeGuard('time');
export const canAccessParkingConfirmStep = makeGuard('confirm');
// A receipt must survive reload without the wizard's transient form state.
// The success component validates the operation ID against authenticated remote data.
export const canAccessParkingSuccessStep: CanActivateFn = () => true;

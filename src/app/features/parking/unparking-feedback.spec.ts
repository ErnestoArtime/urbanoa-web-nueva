import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ParkingSessionService } from '../../core/services/parking-session.service';
import { TranslationService } from '../../core/services/translation.service';
import { UnparkingDialogComponent } from './unparking-dialog/unparking-dialog.component';

describe('UnparkingDialogComponent', () => {
  function setup(refundAmount: number) {
    const quote = { success: true, source: 'remote' as const, refundAmount };
    const error = signal<string | null>(null);
    const leave = jasmine.createSpy('leaveParking').and.resolveTo(true);
    const quoteUnparking = jasmine.createSpy('quoteUnparking').and.resolveTo(quote);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: ParkingSessionService, useValue: { quoteUnparking, leaveParking: leave, unparkError: error } },
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
      ],
    });
    const fixture = TestBed.createComponent(UnparkingDialogComponent);
    const view: HTMLElement = fixture.nativeElement;
    const primary = () => view.querySelector<HTMLButtonElement>('.result-action:last-child')!;
    return { fixture, view, primary, error, leave, quote };
  }

  it('keeps the quote with its parking, prevents a repeated confirmation and displays an OPS failure', async () => {
    const { fixture, view, primary, error, leave, quote } = setup(5.3);
    leave.and.callFake(async () => {
      error.set('OPS rejected the confirmation');
      return false;
    });
    await fixture.componentInstance.open('ticket-1');
    await fixture.whenStable();
    expect(view.textContent).toContain('dashboard.unparkConfirmDetail');
    primary().click();
    primary().click();
    await fixture.whenStable();
    expect(leave).toHaveBeenCalledOnceWith('ticket-1', quote);
    expect(view.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(view.textContent).toContain('OPS rejected the confirmation');
    primary().click();
    await fixture.whenStable();
    expect(fixture.componentInstance.active()).toBeFalse();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('supports cancellation and closing a successful session with zero refund', async () => {
    const { fixture, view, primary, leave } = setup(0);
    await fixture.componentInstance.open('ticket-1');
    await fixture.whenStable();
    expect(view.textContent).toContain('dashboard.unparkNoRefund');
    view.querySelector<HTMLButtonElement>('.result-action')!.click();
    expect(fixture.componentInstance.active()).toBeFalse();
    expect(leave).not.toHaveBeenCalled();

    await fixture.componentInstance.open('ticket-2');
    await fixture.whenStable();
    primary().click();
    await fixture.whenStable();
    expect(view.textContent).toContain('dashboard.unparkSuccess');
    primary().click();
    await fixture.whenStable();
    expect(fixture.componentInstance.active()).toBeFalse();
  });
});

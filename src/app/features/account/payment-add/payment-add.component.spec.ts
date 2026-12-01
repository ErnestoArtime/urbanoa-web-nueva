import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OpsApiError } from '../../../core/api/ops-api.types';
import { TranslationService } from '../../../core/services/translation.service';
import { MainCard, WalletService } from '../../../core/services/wallet.service';
import { PaymentAddComponent } from './payment-add.component';

describe('PaymentAddComponent card confirmation', () => {
  const card = (id: string): MainCard => ({ id, brand: 'Visa', last4: '1234', expiryDate: '12/30', cardholderName: '' });

  async function setup(realTemplate = false) {
    const wallet = {
      load: jasmine.createSpy('load').and.resolveTo(),
      responseError: () => null,
      loadPaymentMethodForm: jasmine.createSpy('form').and.resolveTo('<html></html>'),
      source: signal<'remote' | 'error'>('remote'),
      cards: signal([card('existing')]),
    };
    TestBed.configureTestingModule({
      imports: [PaymentAddComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: WalletService, useValue: wallet },
        { provide: TranslationService, useValue: { currentLang$: () => 'es', translate: (key: string) => key } },
      ],
    });
    if (!realTemplate) {
      TestBed.overrideComponent(PaymentAddComponent, { set: { template: '<iframe #paymentFrame title="Test"></iframe>' } });
    }
    const fixture = TestBed.createComponent(PaymentAddComponent);
    await fixture.whenStable();
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const message = (origin = window.location.origin, source: Window | null = frame.contentWindow) => {
      window.dispatchEvent(new MessageEvent('message', { data: 'urbanoa-card-added', origin, source }));
    };
    return { wallet, fixture, message };
  }

  it('shows the OPS error only in the result dialog and keeps the retry action after dismissal', async () => {
    const { wallet, fixture } = await setup(true);
    const root = fixture.nativeElement as HTMLElement;
    const makeError = () =>
      new OpsApiError('backend', 'CreatePaymentMethodFormAPI', 'Error genérico', 200, {
        code: -9,
        type: 2,
        message_ES: 'Error genérico',
      });
    wallet.loadPaymentMethodForm.and.callFake(async () => {
      throw makeError();
    });
    await fixture.componentInstance.loadForm();
    await fixture.whenStable();

    const dialog = () => root.querySelector<HTMLElement>('[role="dialog"]');
    const retry = () => root.querySelector<HTMLButtonElement>('.state button.btn-primary');
    expect(dialog()?.querySelector('.result-message')?.textContent?.trim()).toBe('Error genérico');
    expect(retry()?.textContent?.trim()).toBe('common.retry');
    dialog()?.querySelector('button')?.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(root.textContent).not.toContain('Error genérico');

    retry()?.click();
    await fixture.whenStable();
    expect(dialog()?.querySelector('.result-message')?.textContent?.trim()).toBe('Error genérico');

    dialog()?.querySelector('button')?.click();
    wallet.loadPaymentMethodForm.and.resolveTo('<html></html>');
    retry()?.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(root.querySelector('iframe')).not.toBeNull();
    expect(wallet.loadPaymentMethodForm).toHaveBeenCalledTimes(4);
  });

  it('requires the expected origin and the actual payment iframe as source', async () => {
    const { wallet, fixture, message } = await setup();
    message('https://unexpected.example.invalid');
    message(window.location.origin, window);
    await fixture.whenStable();
    expect(wallet.load).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.success()).toBeFalse();
  });

  it('requires a new card in an authenticated successful catalogue load and retries without repeating the form', async () => {
    const { wallet, fixture, message } = await setup();
    message();
    await fixture.whenStable();
    expect(fixture.componentInstance.success()).toBeFalse();
    expect(fixture.componentInstance.confirmationError()).toBeTrue();
    wallet.load.and.callFake(async () => {
      wallet.cards.set([card('existing'), card('new')]);
    });
    fixture.componentInstance.retry();
    await fixture.whenStable();
    expect(fixture.componentInstance.success()).toBeTrue();
    expect(wallet.loadPaymentMethodForm).toHaveBeenCalledTimes(1);
  });

  it('does not accept a new-looking card when the remote refresh failed', async () => {
    const { wallet, fixture, message } = await setup();
    wallet.load.and.callFake(async () => {
      wallet.source.set('error');
      wallet.cards.set([card('new')]);
    });
    message();
    await fixture.whenStable();
    expect(fixture.componentInstance.success()).toBeFalse();
    expect(fixture.componentInstance.confirmationError()).toBeTrue();
  });

  it('ignores duplicate completion messages while checking the backend and emits one confirmed addition', async () => {
    const { wallet, fixture, message } = await setup();
    let finish!: () => void;
    wallet.load.and.returnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const added = jasmine.createSpy('added');
    fixture.componentInstance.added.subscribe(added);
    message();
    message();
    expect(wallet.load).toHaveBeenCalledTimes(2);
    wallet.cards.set([card('new')]);
    finish();
    await fixture.whenStable();
    expect(added).toHaveBeenCalledTimes(1);
  });
});

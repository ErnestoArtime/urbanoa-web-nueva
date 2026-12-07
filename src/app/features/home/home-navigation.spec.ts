import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom, take } from 'rxjs';
import { routes } from '../../app.routes';
import { OpsApiClient } from '../../core/api/ops-api-client.service';
import { OPS_ENDPOINTS } from '../../core/api/ops-endpoints';
import { OpsSessionService } from '../../core/api/ops-session.service';
import { AuthService } from '../../core/services/auth.service';
import { DashboardApiService } from '../../core/services/dashboard-api.service';
import { TranslationService } from '../../core/services/translation.service';

function recentOpDate(): string {
  const day = new Date(Date.now() - 86_400_000);
  const part = (value: number) => String(value).padStart(2, '0');
  return `120000${part(day.getDate())}${part(day.getMonth() + 1)}${part(day.getFullYear() % 100)}`;
}

describe('Home navigation to actual feature routes', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let responses: Map<string, unknown>;

  beforeEach(async () => {
    responses = new Map<string, unknown>([
      [OPS_ENDPOINTS.user.query, { names: 'Navigation', firstSurname: 'Test', email: 'navigation@example.test' }],
      [OPS_ENDPOINTS.user.plates, { plates: [{ plate: '1234ABC', favorite: 1 }] }],
      [OPS_ENDPOINTS.user.operations, [{ operationNumber: 123, operationType: 7, paymentAmount: 100, opDate: recentOpDate() }]],
      [OPS_ENDPOINTS.wallet.credit, 2000],
      [OPS_ENDPOINTS.wallet.paymentMethods, { payMethods: [] }],
      [OPS_ENDPOINTS.parking.contracts, { contractlist: [] }],
    ]);
    const read = (endpoint: string) => Promise.resolve(responses.get(endpoint) ?? {});
    // Retain the production child routes, layouts and components. Only omit the
    // outer app chrome and replace authentication/network responses.
    const appRoute = routes.find((route) => route.path === 'app')!;
    await TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'app', children: appRoute.children }, ...routes.filter((route) => route.path === 'onboarding')]),
        { provide: AuthService, useValue: { ensureActiveSession: () => true } },
        {
          provide: OpsApiClient,
          useValue: { get: read, getOrNull: read, post: read, postOrNull: read, serverNow: () => new Date(2026, 9, 20, 12) },
        },
        {
          provide: TranslationService,
          useValue: {
            translate: (key: string) => key,
            translateLabel: (value: string) => value,
            currentLang$: () => 'es',
            pendingLang: () => null,
            failedLang: () => null,
          },
        },
      ],
    }).compileComponents();
    TestBed.inject(OpsSessionService).setToken('navigation-test');
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create('/app/home');
    await TestBed.inject(DashboardApiService).load();
    await harness.fixture.whenStable();
    harness.detectChanges();
  });

  async function click(selector: string, target: string, contentSelector: string): Promise<void> {
    const element = harness.routeNativeElement!.querySelector<HTMLElement>(selector);
    expect(element).withContext(selector).not.toBeNull();
    const navigation = firstValueFrom(
      router.events.pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
      ),
    );
    element!.click();
    await navigation;
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe(target);
    expect(harness.routeNativeElement!.querySelector(contentSelector)).withContext(target).not.toBeNull();
  }

  it('opens the vehicle list from its summary', async () => {
    await click('.manage-vehicles', '/app/account/vehicles', '.vehicles-list');
  });

  it('keeps the card actions available when the list scrolls after opening the menu', async () => {
    responses.set(OPS_ENDPOINTS.wallet.paymentMethods, {
      payMethods: [
        { id: 1, favorite: 1, cardBrand: 'Visa', mask: '****1234', description: '', expDate: '12/30' },
        { id: 2, favorite: 0, cardBrand: 'Visa', mask: '****4321', description: '', expDate: '12/30' },
      ],
    });
    await click('a[href="/app/account/payment-methods"]', '/app/account/payment-methods', '.wallet-scroll');

    const list = harness.routeNativeElement!.querySelector<HTMLElement>('.wallet-scroll')!;
    const card = list.querySelector('.card-item:last-child')!;
    const trigger = card.querySelector<HTMLButtonElement>('.kebab-button')!;
    spyOn(list, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 100, 500, 400));
    spyOn(trigger, 'getBoundingClientRect').and.returnValues(
      new DOMRect(400, 420, 30, 30),
      new DOMRect(400, 400, 30, 30),
      new DOMRect(400, 50, 30, 30),
    );

    trigger.click();
    list.dispatchEvent(new Event('scroll'));
    await harness.fixture.whenStable();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(card.querySelector('[role="menuitem"]')?.parentElement?.textContent).toContain('account.setPrimaryCard');

    list.dispatchEvent(new Event('scroll'));
    await harness.fixture.whenStable();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the profile form from account completion', async () => {
    await click('a[href="/app/account/profile"]', '/app/account/profile', 'form input[formControlName="name"]');
  });

  it('opens location setup from account completion', async () => {
    await click('a[href="/onboarding/location"]', '/onboarding/location', 'app-onboarding-location .location-page');
  });

  it('opens a recent operation and renders its details', async () => {
    await click('app-recent-operations-card a.list-item', '/app/operations/detail/123', '.operation-detail-page');
  });

  it('opens all operations and then an operation from the history', async () => {
    await click('.view-all-link', '/app/operations', '.history-list');
    await click('.history-list a.ops-row', '/app/operations/detail/123', '.operation-detail-page');
  });
});

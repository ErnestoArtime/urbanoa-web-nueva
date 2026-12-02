import { ACCOUNT_MENU, NAV_ITEMS } from './navigation';

describe('navigation', () => {
  it('opens the map as home with the car icon and hides the dashboard', () => {
    const home = NAV_ITEMS[0];
    expect(home.path).toBe('/app/parking');
    expect(home.labelKey).toBe('nav.home');
    expect(home.icon).toBe('directions_car');
    expect(NAV_ITEMS.some((item) => item.path === '/app/home')).toBeFalse();
  });

  it('does not offer settings in the account menu', () => {
    expect(ACCOUNT_MENU.some((item) => item.key === 'settings')).toBeFalse();
  });
});

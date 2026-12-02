import { DestroyRef, inject, signal } from '@angular/core';

export function wideLayoutSignal() {
  const query = typeof window === 'undefined' ? undefined : window.matchMedia('(min-width: 960px)');
  const wide = signal(query?.matches ?? false);
  if (query) {
    const onChange = (event: MediaQueryListEvent) => wide.set(event.matches);
    query.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  }
  return wide.asReadonly();
}

import { currentUrlSignal } from '../../core/utils/current-url';
import { AppIconComponent } from '../../shared/icons/app-icon.component';
import { OperationsService } from '../../core/services/operations.service';
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, Router } from '@angular/router';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { NAV_ITEMS, ACCOUNT_MENU } from '../../shared/constants/navigation';

const CHILD_LABELS = new Map(ACCOUNT_MENU.map((m) => [m.path, m.labelKey]));

@Component({
  selector: 'app-bottom-nav',
  imports: [AppIconComponent, RouterLink, RouterLinkActive, TranslatePipe],
  template: `
    <nav class="bottom-nav">
      @for (item of navItems; track item.path) {
        <a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page" class="bottom-nav-item">
          <span class="bottom-nav-pill">
            @switch (item.icon) {
              @case ('directions_car') {
                <app-icon name="carFilled" class="bottom-nav-icon" [size]="25" [stroke]="false" />
              }
              @case ('operations') {
                <app-icon name="operations" class="bottom-nav-icon" [size]="25" [stroke]="false" />
                @if (operationsBadgeCount() > 0) {
                  <span class="active-count">{{ operationsBadgeCount() }}</span>
                }
              }
              @case ('account') {
                <app-icon name="account" class="bottom-nav-icon" [size]="25" [stroke]="false" />
              }
            }
          </span>
          @if (childLabelFor(item.path); as childLabel) {
            <span class="bottom-nav-label">{{ childLabel | translate }}</span>
          } @else {
            <span class="bottom-nav-label">{{ item.labelKey | translate }}</span>
          }
        </a>
      }
    </nav>
  `,
  styleUrl: './bottom-nav.component.css',
})
export class BottomNavComponent {
  readonly operationsBadgeCount = inject(OperationsService).operationsBadgeCount;
  private readonly router = inject(Router);
  readonly navItems = NAV_ITEMS;

  private readonly currentUrl = currentUrlSignal(this.router);

  /** Returns the child label key if current URL is a child of `parentPath`, else null. */
  childLabelFor(parentPath: string): string | null {
    const url = this.currentUrl();
    if (!url || url === parentPath) return null;
    const prefix = parentPath + '/';
    if (!url.startsWith(prefix)) return null;
    const childPath = url.split('?')[0];
    return CHILD_LABELS.get(childPath) ?? null;
  }
}

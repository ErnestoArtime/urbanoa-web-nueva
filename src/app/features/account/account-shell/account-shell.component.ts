import { EuroPipe } from '../../../shared/pipes/euro.pipe';
import { LangSelectorComponent } from '../../../shared/components/lang-selector/lang-selector.component';
import { WalletService } from '../../../core/services/wallet.service';
import { AccountStoreLinksService } from '../account-store-links.service';
import { currentUrlSignal } from '../../../core/utils/current-url';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { ResultModalComponent } from '../../../shared/components/result-modal/result-modal.component';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { ACCOUNT_MENU } from '../../../shared/constants/navigation';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { SplitViewComponent } from '../../../layout/split-view/split-view.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';
import { TranslationService } from '../../../core/services/translation.service';

@Component({
  selector: 'app-account-shell',
  providers: [AccountStoreLinksService],
  imports: [
    EuroPipe,
    LangSelectorComponent,
    RouterLink,
    RouterLinkActive,
    AppIconComponent,
    LoaderComponent,
    ResultModalComponent,
    SplitViewComponent,
    TranslatePipe,
  ],
  template: `
    <app-split-view
      [class.account-split]="isVehicleRoute() || isPaymentMethodsRoute()"
      [hideList]="!isRootRoute()"
      [hideDetail]="isRootRoute()"
    >
      <div splitList class="account-master">
        <h1 class="page-title">{{ 'account.title' | translate }}</h1>
        <div class="account-profile">
          <span class="account-avatar"><app-icon name="myAccount" [size]="24" [stroke]="false" /></span>
          <div>
            @if (user().name) {
              <small>{{ user().name }} {{ user().surname }}</small>
            }
            <strong>{{ user().email }}</strong>
            @if (walletService.balanceAvailable()) {
              <span>{{ walletService.balance() | euro }}</span>
            }
          </div>
          <app-lang-selector class="account-language" />
        </div>
        <ul class="list account-list">
          @for (item of menu; track item.key; let i = $index) {
            @if (itemGroupLabel(i); as group) {
              <li class="menu-group">{{ group | translate }}</li>
            }
            @if (item.key === 'share' || item.key === 'review') {
              <button type="button" class="list-item account-item" (click)="storeLinks.open(item.key)">
                <span class="account-item-icon-wrap"><app-icon [name]="item.icon" class="account-item-icon" [stroke]="false" /></span>
                <div class="list-item-content">
                  <div class="list-item-title">{{ item.labelKey | translate }}</div>
                </div>
                <span class="list-item-chevron"><app-icon name="arrowRight" [size]="24" [stroke]="false" /></span>
              </button>
            } @else {
              <a
                [routerLink]="item.path"
                class="list-item account-item"
                routerLinkActive="active"
                [routerLinkActiveOptions]="{ exact: item.path === '/app/account' }"
              >
                <span class="account-item-icon-wrap">
                  <app-icon [name]="item.icon" class="account-item-icon" [stroke]="false" />
                  @if (hasWarning(item.key)) {
                    <span class="account-warning-dot" role="img" [attr.aria-label]="'account.incompleteData' | translate"></span>
                  }
                </span>
                <div class="list-item-content">
                  <div class="list-item-title">{{ item.labelKey | translate }}</div>
                </div>
                <span class="list-item-chevron"><app-icon name="arrowRight" [size]="24" [stroke]="false" /></span>
              </a>
            }
          }
        </ul>
        <button type="button" class="account-logout" (click)="logout()">
          {{ 'account.logout' | translate }}
          <app-icon name="logout" class="logout-icon" [size]="24" [stroke]="false" />
        </button>
        <button type="button" class="account-logout account-delete" (click)="confirmingDelete.set(true)">
          {{ 'account.deleteAccount.action' | translate }}
          <app-icon name="delete" class="logout-icon" [size]="24" [stroke]="false" />
        </button>
      </div>
    </app-split-view>

    @if (deleteError(); as message) {
      <app-result-modal
        type="error"
        [title]="'account.deleteAccount.title' | translate"
        [message]="message"
        [primaryText]="'common.accept' | translate"
        (primaryAction)="deleteError.set('')"
      />
    } @else if (confirmingDelete()) {
      <app-result-modal
        type="confirmation"
        [title]="'account.deleteAccount.title' | translate"
        [message]="'account.deleteAccount.warning' | translate"
        [primaryText]="'common.accept' | translate"
        [secondaryText]="'common.cancel' | translate"
        (primaryAction)="confirmDelete()"
        (secondaryAction)="confirmingDelete.set(false)"
      />
    }
    <app-loader [visible]="deleting()" [message]="'common.loading' | translate" />

    @if (storeLinks.toast()) {
      <div class="toast">{{ storeLinks.toast() }}</div>
    }
  `,
  styleUrl: './account-shell.component.css',
})
export class AccountShellComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly translationService = inject(TranslationService);
  readonly walletService = inject(WalletService);
  readonly menu = ACCOUNT_MENU;
  readonly user = this.userService.user;
  protected readonly storeLinks = inject(AccountStoreLinksService);
  readonly confirmingDelete = signal(false);
  readonly deleting = signal(false);
  readonly deleteError = signal('');

  private readonly url = currentUrlSignal(this.router);

  readonly profileIncomplete = computed(() => {
    const user = this.user();
    return [user.name, user.surname, user.secondSurname, user.nif, user.phone].some((value) => !value?.trim());
  });
  readonly taxDataIncomplete = computed(() => {
    const address = this.user().address;
    return [this.user().nif, address.city, address.province, address.country].some((value) => !value?.trim());
  });

  hasWarning(key: string): boolean {
    return (key === 'profile' && this.profileIncomplete()) || (key === 'tax-data' && this.taxDataIncomplete());
  }

  readonly isRootRoute = () => this.url() === '/app/account';
  readonly isVehicleRoute = () => this.url().startsWith('/app/account/vehicles');
  readonly isPaymentMethodsRoute = () => this.url().startsWith('/app/account/payment-methods');

  ngOnInit(): void {
    void this.userService.load({ reuseRecent: true });
    if (!this.walletService.loading()) void this.walletService.load({ balanceOnly: true, reuseRecent: true });
  }

  readonly itemGroupLabel = (index: number) => {
    const item = this.menu[index];
    const prev = this.menu[index - 1];
    return index === 0 || prev.groupKey !== item.groupKey ? item.groupKey : null;
  };

  async confirmDelete(): Promise<void> {
    if (this.deleting()) return;
    this.confirmingDelete.set(false);
    this.deleting.set(true);
    try {
      await this.authService.cancelAccount();
      await this.router.navigateByUrl('/auth/login');
    } catch (error) {
      this.deleteError.set(apiErrorMessage(error, this.translationService));
    } finally {
      this.deleting.set(false);
    }
  }

  logout(): void {
    void this.authService.logout();
  }
}

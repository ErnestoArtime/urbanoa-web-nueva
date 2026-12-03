import { inject, Injectable, signal } from '@angular/core';
import { TranslationService } from '../../core/services/translation.service';
import { APP_BRAND } from '../../shared/constants/app-brand';

@Injectable()
export class AccountStoreLinksService {
  private readonly translations = inject(TranslationService);
  readonly toast = signal('');

  async open(action: 'share' | 'review'): Promise<void> {
    if (action === 'review') {
      window.open(APP_BRAND.storeUrl, '_blank');
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({
          title: APP_BRAND.name,
          text: this.translations.translate('account.shareText', { brand: APP_BRAND.name }),
          url: APP_BRAND.storeUrl,
        });
      } else {
        await navigator.clipboard.writeText(APP_BRAND.storeUrl);
        this.toast.set(this.translations.translate('account.linkCopied'));
      }
    } catch {
      // Dismissing the share sheet or denying clipboard access requires no feedback.
    }
  }
}

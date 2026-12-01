import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { Component, inject, OnInit, signal } from '@angular/core';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { LoaderComponent } from '../../../shared/components/loader/loader.component';
import { ResultModalComponent } from '../../../shared/components/result-modal/result-modal.component';
import { DetailPanelHeaderComponent } from '../../../layout/detail-panel-header/detail-panel-header.component';
import { NotificationsService } from '../../../core/services/notifications.service';

@Component({
  selector: 'app-account-notifications',
  imports: [OpsErrorModalComponent, DetailPanelHeaderComponent, TranslatePipe, ResultModalComponent, LoaderComponent],
  template: `
    <app-loader [visible]="loading() || saving()" [message]="'common.loading' | translate" />
    <div class="page account-static-page account-form-page">
      <app-detail-panel-header [title]="'account.notifications.title' | translate" backRoute="/app/account" />
      <div class="account-editor-body">
        @if (loadFailed() || notifications.source() === 'error' || requestError()) {
          <app-ops-error-modal
            [error]="errorForDisplay()"
            fallbackKey="account.notifications.syncError"
            [suspended]="loading() || saving()"
          />
        }
        @if (loadFailed()) {
          <button type="button" class="btn btn-secondary" (click)="loadPreferences()">{{ 'common.retry' | translate }}</button>
        }
        <div class="card">
          <p class="section-title">{{ 'account.notifications.app' | translate }}</p>
          @for (notif of appNotifications; track notif.key) {
            <label class="switch-row"
              ><span>{{ notif.labelKey | translate }}</span
              ><input
                type="checkbox"
                [disabled]="loading() || saving() || loadFailed()"
                [checked]="notif.enabled"
                (change)="notif.enabled = checked($event)" /><span class="switch"></span
            ></label>
          }
          <label class="switch-row"
            ><span>{{ 'account.notifications.feedback' | translate }}</span
            ><input
              type="checkbox"
              [disabled]="loading() || saving() || loadFailed()"
              [checked]="feedbackApp"
              (change)="feedbackApp = checked($event)" /><span class="switch"></span
          ></label>
        </div>
        <div class="card mt-1">
          <p class="section-title">{{ 'account.notifications.email' | translate }}</p>
          @for (notif of emailNotifications; track notif.key) {
            <label class="switch-row"
              ><span>{{ notif.labelKey | translate }}</span
              ><input
                type="checkbox"
                [disabled]="loading() || saving() || loadFailed()"
                [checked]="notif.enabled"
                (change)="notif.enabled = checked($event)" /><span class="switch"></span
            ></label>
          }
          <label class="switch-row"
            ><span>{{ 'account.notifications.feedback' | translate }}</span
            ><input
              type="checkbox"
              [disabled]="loading() || saving() || loadFailed()"
              [checked]="feedbackEmail"
              (change)="feedbackEmail = checked($event)" /><span class="switch"></span
          ></label>
        </div>
      </div>
      <div class="account-editor-actions">
        <button type="button" class="btn btn-primary btn-block" [disabled]="loading() || saving() || loadFailed()" (click)="save()">
          {{ 'account.notifications.save' | translate }}
        </button>
      </div>
      @if (saved()) {
        <app-result-modal
          type="success"
          [title]="'account.notifications.successTitle' | translate"
          [message]="'account.notifications.successDetail' | translate"
          [primaryText]="'common.accept' | translate"
          (primaryAction)="saved.set(false)"
        />
      }
    </div>
  `,
  styleUrls: ['../account-editor.css'],
})
export class AccountNotificationsComponent implements OnInit {
  errorForDisplay(): unknown {
    return this.requestError() ?? this.notifications.lastError?.();
  }

  readonly notifications = inject(NotificationsService);
  readonly saved = signal(false);
  readonly requestError = signal<unknown>(null);
  readonly saving = signal(false);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly appNotifications = [
    { key: 'ending-parking', labelKey: 'account.notifications.endingParking', enabled: true },
    { key: 'fine-warning', labelKey: 'account.notifications.fineWarning', enabled: true },
    { key: 'recharge-confirm', labelKey: 'account.notifications.rechargeConfirm', enabled: true },
  ];
  readonly emailNotifications = [
    { key: 'parking-receipt', labelKey: 'account.notifications.parkingReceipt', enabled: true },
    { key: 'fine-warning', labelKey: 'account.notifications.fineWarning', enabled: false },
    { key: 'recharge-confirm', labelKey: 'account.notifications.rechargeConfirm', enabled: false },
  ];
  feedbackApp = true;
  feedbackEmail = false;

  async ngOnInit(): Promise<void> {
    await this.loadPreferences();
  }

  async loadPreferences(): Promise<void> {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.requestError.set(null);
    try {
      const value = await this.notifications.load();
      if (this.notifications.source() !== 'remote') {
        this.loadFailed.set(true);
        return;
      }
      this.appNotifications[0].enabled = value.unparkingNotifications === 1;
      this.appNotifications[1].enabled = value.fineNotifications === 1;
      this.appNotifications[2].enabled = value.rechargeNotifications === 1;
      this.emailNotifications[0].enabled = value.emailParkingNotifications === 1;
      this.emailNotifications[1].enabled = value.emailFineNotifications === 1;
      this.emailNotifications[2].enabled = value.emailRechargeNotifications === 1;
      this.feedbackApp = value.feedbackNotifications === 1;
      this.feedbackEmail = value.emailFeedbackNotifications === 1;
    } catch (error) {
      this.requestError.set(error);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    if (this.saving() || this.loading() || this.loadFailed()) return;
    this.saving.set(true);
    this.requestError.set(null);
    try {
      const current = this.notifications.preferences();
      const result = await this.notifications.save({
        ...current,
        unparkingNotifications: Number(this.appNotifications[0].enabled),
        fineNotifications: Number(this.appNotifications[1].enabled),
        rechargeNotifications: Number(this.appNotifications[2].enabled),
        emailParkingNotifications: Number(this.emailNotifications[0].enabled),
        emailFineNotifications: Number(this.emailNotifications[1].enabled),
        emailRechargeNotifications: Number(this.emailNotifications[2].enabled),
        feedbackNotifications: Number(this.feedbackApp),
        emailFeedbackNotifications: Number(this.feedbackEmail),
      });
      this.saved.set(result === 'remote');
    } catch (error) {
      this.requestError.set(error);
    } finally {
      this.saving.set(false);
    }
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}

import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { AppIconComponent } from '../../../shared/icons/app-icon.component';
import { TranslationService } from '../../../core/services/translation.service';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import { PasswordService } from '../../../core/services/password.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-reset-password',
  imports: [OpsErrorModalComponent, AppIconComponent, ReactiveFormsModule, RouterLink, TranslatePipe],
  template: `
    <main class="auth-page auth-page-centered">
      <section class="auth-panel" aria-labelledby="reset-password-title">
        <header class="auth-title-row">
          <a routerLink="/auth/login" class="auth-back" [attr.aria-label]="'common.back' | translate"
            ><app-icon name="arrowBackBlack24" [size]="24" [stroke]="false"
          /></a>
          <h1 id="reset-password-title" class="auth-flow-title">{{ 'auth.reset.title' | translate }}</h1>
        </header>
        <p class="auth-flow-intro auth-flow-intro-start">{{ 'auth.reset.subtitle' | translate }}</p>
        <form [formGroup]="form" (ngSubmit)="onSubmit()">
          <div class="form-group">
            <label class="outlined-field"
              ><span>{{ 'auth.register.email' | translate }}</span
              ><input id="reset-password-email" type="email" formControlName="email" autocomplete="email"
            /></label>
            @if (form.controls.email.touched && form.controls.email.invalid) {
              <p class="form-error">
                {{ (form.controls.email.hasError('email') ? 'auth.reset.emailInvalid' : 'auth.reset.emailRequired') | translate }}
              </p>
            }
          </div>
          @if (errorKey()) {
            <app-ops-error-modal [message]="errorKey()" (closed)="errorKey.set('')" />
          }
          <button type="submit" class="btn btn-primary btn-block" [disabled]="submitting()">
            {{ (submitting() ? 'auth.reset.sending' : 'auth.reset.generateCode') | translate }}
          </button>
        </form>
      </section>
    </main>
  `,
  styleUrls: ['../../../shared/styles/auth-panel.css', '../../../shared/styles/auth-flow.css'],
})
export class ResetPasswordComponent {
  private readonly errorTranslation = inject(TranslationService);
  private readonly passwordService = inject(PasswordService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);

  readonly submitting = signal(false);
  readonly errorKey = signal('');

  readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  async onSubmit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorKey.set('');
    const { email } = this.form.getRawValue();

    try {
      await this.passwordService.requestCode(email);
      await this.router.navigate(['/auth/reset-password-code'], { queryParams: { email } });
    } catch (error) {
      this.errorKey.set(apiErrorMessage(error, this.errorTranslation, { unauthorized: 'auth.reset.unknownEmail' }));
    } finally {
      this.submitting.set(false);
    }
  }
}

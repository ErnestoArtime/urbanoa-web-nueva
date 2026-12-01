import { OpsErrorModalComponent } from '../../../shared/components/result-modal/ops-error-modal.component';
import { TranslationService } from '../../../core/services/translation.service';
import { apkPasswordValidator } from '../../../shared/utils/password-validation';
import { Component, inject, input, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LucideEye, LucideEyeOff, LucideKeyRound } from '@lucide/angular';
import { apiErrorMessage } from '../../../core/http/api-error-key';
import { PasswordService } from '../../../core/services/password.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

function passwordsMatch(control: AbstractControl): ValidationErrors | null {
  const password = control.get('password')?.value;
  const confirmation = control.get('confirmation')?.value;
  return password && confirmation && password !== confirmation ? { passwordMismatch: true } : null;
}

@Component({
  selector: 'app-reset-password-confirm',
  imports: [OpsErrorModalComponent, ReactiveFormsModule, RouterLink, LucideEye, LucideEyeOff, LucideKeyRound, TranslatePipe],
  template: `
    <main class="auth-page auth-page-centered">
      <section class="auth-panel">
        <div class="auth-icon" aria-hidden="true"><svg lucideKeyRound size="28"></svg></div>
        <h1 class="auth-flow-title">{{ 'auth.newPassword.title' | translate }}</h1>
        <p class="auth-flow-intro">{{ 'auth.newPassword.subtitle' | translate }}</p>
        @if (email()) {
          <form [formGroup]="form" (ngSubmit)="onSubmit()">
            <div class="form-group">
              <label class="form-label" for="recovery-code">{{ 'auth.newPassword.code' | translate }}</label>
              <input id="recovery-code" class="form-input" formControlName="code" inputmode="numeric" autocomplete="one-time-code" />
              @if (form.controls.code.touched && form.controls.code.invalid) {
                <p class="form-error">{{ 'auth.newPassword.codeRequired' | translate }}</p>
              }
            </div>
            <div class="form-group">
              <label class="form-label" for="recovery-password">{{ 'auth.newPassword.password' | translate }}</label>
              <div class="password-field">
                <input
                  class="form-input"
                  [type]="showPassword() ? 'text' : 'password'"
                  id="recovery-password"
                  formControlName="password"
                  autocomplete="new-password"
                /><button type="button" (click)="togglePassword()" [attr.aria-label]="'auth.newPassword.togglePassword' | translate">
                  @if (showPassword()) {
                    <svg lucideEyeOff size="20"></svg>
                  } @else {
                    <svg lucideEye size="20"></svg>
                  }
                </button>
              </div>
              @if (form.controls.password.touched && form.controls.password.invalid) {
                <p class="form-error">{{ 'auth.newPassword.passwordTooShort' | translate }}</p>
              }
            </div>
            <div class="form-group">
              <label class="form-label" for="recovery-confirmation">{{ 'auth.newPassword.confirmation' | translate }}</label>
              <div class="password-field">
                <input
                  class="form-input"
                  [type]="showConfirmation() ? 'text' : 'password'"
                  id="recovery-confirmation"
                  formControlName="confirmation"
                  autocomplete="new-password"
                /><button type="button" (click)="toggleConfirmation()" [attr.aria-label]="'auth.newPassword.togglePassword' | translate">
                  @if (showConfirmation()) {
                    <svg lucideEyeOff size="20"></svg>
                  } @else {
                    <svg lucideEye size="20"></svg>
                  }
                </button>
              </div>
              @if (form.controls.confirmation.touched && form.hasError('passwordMismatch')) {
                <p class="form-error">{{ 'auth.newPassword.passwordMismatch' | translate }}</p>
              }
            </div>
            @if (errorKey()) {
              <app-ops-error-modal [message]="errorKey()" (closed)="errorKey.set('')" />
            }
            <button type="submit" class="btn btn-primary btn-block" [disabled]="submitting()">
              {{ (submitting() ? 'auth.newPassword.saving' : 'auth.newPassword.save') | translate }}
            </button>
          </form>
        } @else {
          <p class="form-error auth-flow-status" role="alert">{{ 'auth.newPassword.missingEmail' | translate }}</p>
          <a routerLink="/auth/reset-password" class="btn btn-primary btn-block">{{ 'auth.reset.title' | translate }}</a>
        }
      </section>
    </main>
  `,
  styleUrls: ['../../../shared/styles/auth-panel.css', '../../../shared/styles/auth-flow.css', './reset-password-confirm.component.css'],
})
export class ResetPasswordConfirmComponent {
  private readonly errorTranslation = inject(TranslationService);
  private readonly passwordService = inject(PasswordService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);

  readonly email = input('');
  readonly showPassword = signal(false);
  readonly showConfirmation = signal(false);
  readonly submitting = signal(false);
  readonly errorKey = signal('');

  readonly form = this.formBuilder.nonNullable.group(
    {
      code: ['', Validators.required],
      password: ['', [Validators.required, apkPasswordValidator]],
      confirmation: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  togglePassword(): void {
    this.showPassword.update((value) => !value);
  }

  toggleConfirmation(): void {
    this.showConfirmation.update((value) => !value);
  }

  async onSubmit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorKey.set('');
    const { code, password } = this.form.getRawValue();

    try {
      await this.passwordService.confirmPasswordReset(this.email(), code, password);
      await this.router.navigateByUrl('/auth/reset-password-success');
    } catch (error) {
      this.errorKey.set(apiErrorMessage(error, this.errorTranslation, { invalidCode: 'auth.newPassword.invalidCode' }));
    } finally {
      this.submitting.set(false);
    }
  }
}

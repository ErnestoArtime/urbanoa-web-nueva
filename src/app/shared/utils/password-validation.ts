import { ValidatorFn } from '@angular/forms';

/** Validator.isValidPasswordLength/isSecurePassword in the 24 September APK. */
export function isValidApkPassword(password: string): boolean {
  return password.length >= 6 && /[0-9]/.test(password);
}

export const apkPasswordValidator: ValidatorFn = (control) =>
  isValidApkPassword(String(control.value ?? '')) ? null : { apkPassword: true };

export const passwordsMatch: ValidatorFn = (control) => {
  const password = control.get('password')?.value;
  const confirmation = control.get('confirmation')?.value;
  return password && confirmation && password !== confirmation ? { passwordMismatch: true } : null;
};

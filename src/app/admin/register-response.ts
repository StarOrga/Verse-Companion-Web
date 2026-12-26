import type { TranslateService } from '@ngx-translate/core';
import type { Role } from '../auth/role.service';

/** Register-form response contract (C5 — `invite-user` edge function). */
type RegisterStatus = 'allowlisted' | 'approved_existing' | 'invited';
/** A success/error line under a form: an i18n key the template translates. */
export interface AdminFlash {
  kind: 'success' | 'error';
  key: string;
  params?: Record<string, unknown>;
}

export interface RegisterResponse {
  status?: RegisterStatus;
  /** The role the account has now; an approved one keeps its own, whatever the form asked for. */
  role?: Role;
  user_exists?: boolean;
  error?: string;
  message?: string;
}

/** The line for an account that kept its role although another one was picked; null when the picked one holds. */
export function roleKept(i18n: TranslateService, email: string, asked: Role, res: RegisterResponse): AdminFlash | null {
  if (res.status !== 'approved_existing' || !res.role || res.role === asked) return null;
  const role = i18n.instant('profile.roles.' + res.role) as string;
  return { kind: 'success', key: 'admin.register.status.role_kept', params: { email, role } };
}

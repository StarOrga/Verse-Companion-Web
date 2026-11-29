/**
 * The i18n key for a `UserFeedbackService.error()` value. The service stores a
 * few short codes of its own next to the `errors.*` keys from `toErrorKey`.
 */
export function feedbackErrorKey(err: string): string {
  switch (err) {
    case 'upload':
      return 'userFeedback.uploadError';
    case 'rate':
      return 'userFeedback.rateLimit';
    case 'preview':
      return 'userFeedback.impersonationBlocked';
    case 'withdrawRefused':
      return 'userFeedback.withdraw.refused';
    default:
      return err;
  }
}

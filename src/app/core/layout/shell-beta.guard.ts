import { inject } from '@angular/core';
import { CanMatchFn } from '@angular/router';
import { BetaService } from '../beta.service';

/**
 * Route variants of the page frame (`shell`, live for everyone): a route entry with
 * `canMatch: [shellBetaOn]` matches unless the frame's kill switch is thrown; the
 * entry after it is the old page that then takes over.
 */
export const shellBetaOn: CanMatchFn = () => inject(BetaService).isEnabled('shell')();

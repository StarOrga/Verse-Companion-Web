import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HqPageNavService } from './hq-page-nav.service';

@Component({ standalone: true, template: '' })
class Blank {}

describe('HqPageNavService', () => {
  it('a link to another Einsatz on the open page moves the focus', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: Blank }])] });
    const nav = TestBed.inject(HqPageNavService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/hq/plan?einsatz=a');
    expect(nav.routeFocus()?.id).toBe('a');
    await router.navigateByUrl('/hq/plan?einsatz=b');
    expect(nav.routeFocus()?.id).toBe('b');
    // A page without the parameter keeps what was chosen.
    await router.navigateByUrl('/hq/now');
    expect(nav.routeFocus()?.id).toBe('b');
  });
});

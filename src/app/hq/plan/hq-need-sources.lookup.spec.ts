import { TestBed } from '@angular/core/testing';
import { CodexService } from '../../codex/codex.service';
import { UexShopService } from '../../codex/uex-shop.service';
import { HqNeedSourcesService } from './hq-need-sources.service';

describe('HqNeedSourcesService lookup', () => {
  it('a failed UEX read ends as "no shop known" for that line and does not stop the others', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CodexService,
          useValue: {
            resolveEntities: async () => new Map(names.map((n, i) => [n, { kind: i % 2 ? 'ship' : 'weapon', name: null, nameLocalized: n }])),
            getCraftingRecipe: async () => null,
          },
        },
        {
          provide: UexShopService,
          useValue: { whereToBuyShip: () => Promise.reject(new Error('down')), whereToBuyEntity: () => Promise.reject(new Error('down')) },
        },
      ],
    });
    const svc = TestBed.inject(HqNeedSourcesService);
    svc.ensure(names);
    await vi.waitFor(() => expect(names.map((n) => svc.sources().get(n)?.state)).toEqual(names.map(() => 'ready')));
    expect(svc.sources().get('a')?.options).toEqual([]);
  });
});

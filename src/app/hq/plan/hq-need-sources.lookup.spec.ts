import { TestBed } from '@angular/core/testing';
import { CodexService } from '../../codex/codex.service';
import { UexShopService } from '../../codex/uex-shop.service';
import { HqNeedSourcesService } from './hq-need-sources.service';

describe('HqNeedSourcesService lookup', () => {
  it('a failed UEX read is a failure, not "no shop known", and does not stop the others', async () => {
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
    await vi.waitFor(() => expect(names.map((n) => svc.sources().get(n)?.state)).toEqual(names.map(() => 'failed')));
    expect(svc.sources().get('a')?.options).toEqual([]);
  });

  function setup(codex: object, uex: object): HqNeedSourcesService {
    TestBed.configureTestingModule({ providers: [{ provide: CodexService, useValue: codex }, { provide: UexShopService, useValue: uex }] });
    return TestBed.inject(HqNeedSourcesService);
  }
  const offer = { price: 5, priceAvg: null, terminal: 'New Deal', terminalId: 1, location: 'Lorville', system: 'Stanton', planet: 'Hurston', place: 'Lorville', updatedAt: null };

  it('asks UEX for a ship by its GUID, because UEX may write the name differently', async () => {
    const whereToBuyShip = vi.fn().mockName('whereToBuyShip').mockResolvedValue([offer]);
    const svc = setup({ resolveEntities: async () => new Map([['SHIP', { kind: 'ship', guid: 'g-1', name: null, nameLocalized: 'Origin 100i' }]]) }, { whereToBuyShip });
    svc.ensure(['SHIP']);
    await vi.waitFor(() => expect(svc.sources().get('SHIP')?.state).toBe('ready'));
    expect(whereToBuyShip).toHaveBeenCalledWith({ guid: 'g-1', name: 'Origin 100i' }, Infinity);
    expect(svc.sources().get('SHIP')?.options.length).toBe(1);
  });

  it('asks a failed one again with the next ensure, an answered one never', async () => {
    const whereToBuyEntity = vi.fn().mockName('whereToBuyEntity').mockRejectedValueOnce(new Error('down')).mockResolvedValue([offer]);
    const resolveEntities = vi.fn().mockName('resolveEntities').mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(new Map([['GUN', { kind: 'weapon', name: null, nameLocalized: 'Gun' }]]));
    const svc = setup({ resolveEntities, getCraftingRecipe: async () => null }, { whereToBuyEntity });
    const settled = async (state: string): Promise<void> => {
      svc.ensure(['GUN']);
      await vi.waitFor(() => expect(svc.sources().get('GUN')?.state).toBe(state));
    };
    await settled('failed'); // the Codex
    await settled('failed'); // UEX
    await settled('ready');
    expect(svc.sources().get('GUN')?.options.length).toBe(1);
    svc.ensure(['GUN']);
    expect(resolveEntities).toHaveBeenCalledTimes(3);
  });

  it('a recipe that could not be read is a failure too, and keeps the shops it found', async () => {
    const svc = setup(
      { resolveEntities: async () => new Map([['GUN', { kind: 'weapon', name: null, nameLocalized: 'Gun' }]]), getCraftingRecipe: () => Promise.reject(new Error('timeout')) },
      { whereToBuyEntity: async () => [offer] },
    );
    svc.ensure(['GUN']);
    await vi.waitFor(() => expect(svc.sources().get('GUN')?.state).toBe('failed'));
    expect(svc.sources().get('GUN')?.options.length).toBe(1);
  });
});

import { sortPatchNew } from './codex-patch-new';
import type { CodexListRow } from './codex.service';

const row = (classNameSlug: string, nameLocalized: string, more: Partial<CodexListRow> = {}) =>
  ({ classNameSlug, nameLocalized, isVariant: false, ...more }) as CodexListRow;

describe('sortPatchNew (#569)', () => {
  it('the 5.0 ship record: five new ships, six editions, two re-filed records', () => {
    const recorded = [
      row('AEGS_Tiburon_Collector_Military', 'Aegis Tiburon Wikelo War Special'),
      row('ANVL_Auxilia', 'Anvil HM6 Auxilia'),
      row('DRAK_Command_Module_Collector_Industrial', 'Drake Command Module'),
      row('DRAK_Ironclad_Assault_Collector_Military', 'Drake Ironclad Assault Wikelo War Special'),
      row('DRAK_Ironclad_Collector_Industrial', 'Drake Ironclad Wikelo Work Special'),
      row('DRAK_Pitbull_Collector_Stealth', 'Drake Pitbull Wikelo Sneak Special'),
      row('GRIN_MFC', 'Greycat MFC'),
      row('MISC_Raptor', 'MISC RAPTOR'),
      row('MISC_Raptor_Cargo', 'MISC PELICAN'),
      row('MISC_Starlite_Collector_Industrial', 'MISC Starlite Wikelo Work Special'),
      row('ORIG_m60', 'Origin M60'),
      row('ORIG_m80_Collector_Stealth', 'Origin M80 Wikelo Sneak Special'),
      row('RSI_Ursa_Rover_Survey', 'RSI Ursa'),
    ];
    const known = [row('DRAK_Command_Module', 'Drake Command Module'), row('RSI_Ursa_Rover', 'RSI Ursa')];
    const out = sortPatchNew('ship', recorded.map((r) => r.classNameSlug), [...recorded, ...known]);
    expect(out.added).toEqual(['ANVL_Auxilia', 'GRIN_MFC', 'MISC_Raptor', 'MISC_Raptor_Cargo', 'ORIG_m60']);
    expect(out.editions.length).toBe(6);
    expect(out.dropped).toEqual(['DRAK_Command_Module_Collector_Industrial', 'RSI_Ursa_Rover_Survey']);
  });

  it('compares item names within their category only, and drops records without a name or a list row', () => {
    const rows = [
      row('helmet_new', 'Nightfall', { attachType: 'Char_Armor_Helmet' }),
      row('poster_old', 'Nightfall', { attachType: 'Decoration' }),
      row('unnamed', '@item_Name_unnamed', { attachType: 'Char_Armor_Helmet' }),
    ];
    expect(sortPatchNew('item', ['helmet_new', 'unnamed', 'hidden'], rows)).toEqual({ added: ['helmet_new'], editions: [], dropped: ['unnamed', 'hidden'] });
  });
});

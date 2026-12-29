import { HQ_PLATE_STYLES } from '../ui/hq-material';

/** Look of the Storage page (its component file is at its size limit). */
export const HQ_STOCK_STYLES = `${HQ_PLATE_STYLES}
      :host { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); min-height: 0; padding-bottom: var(--sc-fab-clear-block, 0px); container-type: inline-size; }
      /* In the HQ page frame on desktop the page is window-tall (#470): head, filter bar and footer keep their height,
         the list region (deck, grid or spots) takes the rest and scrolls inside. */
      @media (min-width: 1024px) and (min-height: 640px) {
        :host(.framed) { padding-bottom: 0; }
        :host(.framed) > * { flex-shrink: 0; }
        :host(.framed) > .main, :host(.framed) > .grid, :host(.framed) > sc-hq-spots { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
        /* What scrolls on fades out at the foot of the region instead of being cut; the room below is only kept when
           the pager or shared entries stand in it. ds-ok: edge fade, as on the phone's chip rows. */
        :host(.framed) > .main, :host(.framed) > .grid { padding-bottom: 28px; mask-image: linear-gradient(180deg, #000 calc(100% - 28px), transparent); }
        :host(.framed) > .foot:not(:has(.pager, .shared)) { display: none; }
      }
      /* In the HQ page frame (beta) on a narrow column: the Lager segments scroll in one row, the place button and the
         actions share the next row, so the first item is no longer below the fold (case hq-redesign §5). */
      @container (max-width: 640px) {
        :host(.framed) .head { gap: var(--sc-space-2, 8px); }
        :host(.framed) .tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; max-width: 100%; box-sizing: border-box; }
        :host(.framed) .tab { flex: none; padding: 0 12px; }
        :host(.framed) .head-r { margin-left: auto; flex: 0 1 auto; flex-wrap: nowrap; }
        :host(.framed) .head-r [scAction][tier='secondary'] { white-space: nowrap; }
        /* D6 (iteration 2): one scrolling chip row per filter group; roles behind a select; the view switch (a table on a
           phone is a desktop tool) leaves; the add action says its short word; the load log follows the items. */
        :host(.framed) .head .tabs { flex: 1 1 100%; }
        :host(.framed) .mode { display: none; }
        :host(.framed) .bar { gap: var(--sc-space-2, 8px); padding: var(--sc-space-2, 8px); }
        :host(.framed) .grp { display: flex; flex: 1 1 100%; gap: var(--sc-space-2, 8px); overflow-x: auto; scrollbar-width: none; min-width: 0;
          mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 24px), transparent); padding-inline-end: var(--sc-space-5, 24px); } /* ds-ok: edge fade */
        :host(.framed) .grp .chip, :host(.framed) .subs { flex: none; }
        :host(.framed) .subs { display: inline-flex; gap: var(--sc-space-2, 8px); }
        :host(.framed) .grp.roles, :host(.framed) .sep { display: none; }
        :host(.framed) .role-sel { display: block; flex: 1 1 10rem; }
        /* B9 phone (mock r4-d2-s4): segment line, then location + actions, then the place select full width; the chips
           with the two toggles are one scrolling line. */
        :host(.framed) .head sc-hq-here-button { order: 1; }
        :host(.framed) .head .head-r { order: 1; }
        :host(.framed) .head .place { order: 2; flex: 1 1 100%; max-width: none; }
        :host(.framed) .line { display: flex; flex: 1 1 100%; min-width: 0; align-items: center; gap: var(--sc-space-2, 8px); overflow-x: auto; scrollbar-width: none;
          mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 24px), transparent); padding-inline-end: var(--sc-space-5, 24px); } /* ds-ok: edge fade */
        :host(.framed) .line .grp { display: contents; }
        :host(.framed) .line .chip, :host(.framed) .line .tog { flex: none; }
        :host(.framed) .line .togs { margin-left: 0; flex: none; }
        :host(.framed) .friend-sel { flex: 1 1 100%; }
        :host(.framed) .quick-new { flex: 1 1 100%; }
        :host(.framed) .lbl-long { display: none; }
        :host(.framed) .lbl-short { display: inline; }
        :host(.framed) .main { grid-template-areas: 'left' 'log'; }
      }
      .role-sel { display: none; }
      .lbl-short { display: none; }
      /* Type floor (design system): the smallest text here is 13px; a bare <small> would render "smaller" than its parent. */
      small { font-size: 0.8125rem; }
      svg { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-3, 12px); min-height: var(--hq-head-h, 48px); }
      .ti { display: grid; place-items: center; width: 40px; height: 40px; border: 1px solid var(--sc-border); border-radius: 8px; color: var(--sc-accent); }
      .ti svg { width: 22px; height: 22px; }
      /* #354: fixed-width title so the tab bar never shifts with the tab name (concept d83b72d8 round 4 a). ds-ok: fixed width. */
      .ttl { flex: 0 0 10rem; min-width: 0; }
      .page-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ttl small { display: block; color: var(--sc-fg-2); font-size: 0.8125rem; letter-spacing: .14em; text-transform: uppercase; }
      .page-title { margin: 0; font: 600 1.6rem / 1.2 var(--sc-font-display); }
      .tabs { display: inline-flex; flex-wrap: wrap; padding: 3px; border: 1px solid var(--sc-border); border-radius: 999px; background: var(--sc-bg-0); }
      .tab { display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 14px; border-radius: 999px; color: var(--sc-fg-2); text-decoration: none; }
      .tab svg { width: 16px; height: 16px; }
      .tab:hover { color: var(--sc-fg-0); }
      .tab[aria-current='page'] { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-accent) 20%, transparent); box-shadow: 0 0 0 1px var(--sc-accent); }
      .tab[aria-current='page'] svg { color: var(--sc-accent); }
      .tab:focus-visible, .chip:focus-visible, .tog:focus-visible, .bay:focus-visible, .mode button:focus-visible, .tile:focus-visible, .set:focus-visible, .lock:focus-visible, .band:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .head-r { margin-left: auto; display: inline-flex; flex-wrap: wrap; justify-content: flex-end; max-width: 100%; align-items: center; gap: var(--sc-space-2, 8px); }
      .mode { display: inline-flex; padding: 3px; border: 1px solid var(--sc-border); border-radius: 8px; }
      .mode button { min-height: 28px; padding: 0 10px; border: 0; border-radius: 4px; background: none; color: var(--sc-fg-2); font: inherit; font-size: 0.8125rem; cursor: pointer; }
      .mode button[aria-pressed='true'] { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); }
      .menu-wrap { position: relative; }
      .menu-wrap svg { width: 18px; height: 18px; fill: currentColor; }
      .menu { position: absolute; z-index: 20; top: calc(100% + 6px); right: 0; min-width: 240px; margin: 0; padding: 6px; list-style: none; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); box-shadow: 0 12px 32px rgb(0 0 0 / 0.5); }
      .menu a, .menu button { display: flex; align-items: center; width: 100%; min-height: 36px; padding: 0 10px; border: 0; border-radius: 4px; background: transparent; color: var(--sc-fg-0); font: inherit; text-align: start; text-decoration: none; cursor: pointer; box-sizing: border-box; }
      .menu a:hover, .menu button:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
      .menu .danger { color: var(--sc-danger); }
      .menu a:focus-visible, .menu button:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
      .err { margin: 0; color: var(--sc-warning); }
      .state { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sc-space-2, 8px); }
      .state p { margin: 0; }
      .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 4px; }
      .grp, .subs { display: contents; }
      .subs > .chip:first-child { margin-left: 4px; box-shadow: -8px 0 0 -6px color-mix(in srgb, var(--sc-accent) 35%, transparent); }
      .chip { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 1px solid var(--sc-border); border-radius: 999px; background: transparent; color: var(--sc-fg-1); font: inherit; font-size: 0.8125rem; cursor: pointer; }
      .chip.sub { height: 26px; border-style: dashed; }
      .chip b { color: var(--sc-fg-2); font-weight: 500; font-variant-numeric: tabular-nums; }
      .chip.zero { opacity: .45; }
      .chip:hover { border-color: var(--sc-accent); opacity: 1; }
      .chip[aria-checked='true'] { color: var(--sc-fg-0); border-color: var(--sc-accent); border-style: solid; background: color-mix(in srgb, var(--sc-accent) 14%, transparent); opacity: 1; }
      .sep { width: 1px; height: 20px; background: var(--sc-border); }
      /* B9: chips and toggles are one line; on wide frames its children lay out in the bar itself. */
      .line { display: contents; }
      .togs { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); margin-left: auto; }
      .quick { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--sc-space-2, 8px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 4px; }
      .quick-line { flex: 1 1 20rem; min-width: 0; }
      .tog { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--sc-fg-2); font: inherit; font-size: 0.8125rem; cursor: pointer; }
      .tog svg { width: 14px; height: 14px; }
      .tog[aria-pressed='true'] { color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 10%, transparent); }
      .wishes { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; min-height: 30px; color: var(--sc-accent); font-size: 0.8125rem; text-decoration: none; }
      .wishes svg { width: 14px; height: 14px; }
      .reset svg { width: 16px; height: 16px; }
      .main { display: grid; grid-template-columns: minmax(0, 1fr) 290px; grid-template-areas: 'left log'; gap: 14px; align-items: start; }
      .left { grid-area: left; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
      .log { grid-area: log; position: sticky; top: var(--sc-space-3, 12px); }
      /* Without a line the log is one line itself, below the list: the stock has the whole width. */
      .main.quiet { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'left' 'log'; gap: var(--sc-space-5, 24px); }
      .main.quiet .log { position: static; }
      @container (max-width: 860px) { .main:not(.quiet) { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'log' 'left'; } .log { position: static; } }
      .bays { display: flex; gap: 6px; min-height: 48px; }
      .bay { flex: 1 1 0; min-width: calc(3ch + 22px); display: flex; flex-direction: column; justify-content: center; padding: 4px 10px; border: 1px solid var(--sc-border); border-radius: 4px; color: var(--sc-fg-0); font: inherit; text-align: start; cursor: pointer;
        background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--sc-accent) 4%, transparent) 0 10px, transparent 10px 20px), var(--sc-bg-0); }
      .bay b { font-size: 0.8125rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bay small { color: var(--sc-fg-2); font-size: 0.8125rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bay[aria-pressed='true'] { border-color: var(--sc-accent); box-shadow: inset 0 0 0 1px var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
      /* The star chart view: the planets above are the place filter, the shelves stand open on the dark. */
      :host-context(.hq-chart) .bays { display: none; }
      :host-context(.hq-chart) .bar { padding: 0; border: 0; }
      /* One lane per kind, its name above it: every lane starts at the same left edge as the ships' pictures. */
      .deck { display: flex; flex-direction: column; gap: var(--sc-space-5, 24px); }
      .lane { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); min-width: 0; }
      sc-hq-stock-fleet.lane { display: block; }
      .lbl { display: flex; align-items: center; gap: var(--sc-space-2, 8px); min-height: 24px; color: var(--sc-fg-1); font: 600 0.8125rem / 1.2 var(--sc-font-display, inherit); letter-spacing: .12em; text-transform: uppercase; }
      .lbl svg { flex: none; width: 18px; height: 18px; color: var(--sc-accent); }
      .lbl b { color: var(--sc-fg-2); font-weight: 500; font-variant-numeric: tabular-nums; }
      .lbl::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, color-mix(in srgb, var(--sc-accent) 24%, transparent), transparent); }
      .row { min-width: 0; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
      /* #337: every container is one size (CRATE_W × CRATE_H − GAP), long content clamps inside it instead of growing it. */
      sc-hq-crate { flex: 0 0 auto; width: 150px; height: 104px; }
      /* Sets: a plate with the outlines of what is in it. */
      .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 232px), 1fr)); gap: var(--sc-space-3, 12px); }
      .cards .set { flex-flow: row wrap; align-items: center; gap: var(--sc-space-3, 12px) var(--sc-space-5, 24px); width: auto; min-height: 96px; box-sizing: border-box; padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px); overflow: hidden; }
      .cards .set.plate { background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 9%, transparent), transparent 90px), var(--sc-bg-0); }
      .what { flex: 1 1 160px; min-width: 0; }
      .what small { display: block; }
      .cards .set b { color: var(--sc-fg-0); font: 600 1rem / 1.25 var(--sc-font-display, inherit); overflow-wrap: anywhere; }
      .cards .set.add { justify-content: center; gap: var(--sc-space-2, 8px); border-color: color-mix(in srgb, var(--sc-accent) 40%, transparent); background: color-mix(in srgb, var(--sc-accent) 4%, transparent); color: var(--sc-fg-1); font-size: 0.875rem; }
      .set.add svg { width: 20px; height: 20px; color: var(--sc-accent); }
      .gear { flex: 1 1 180px; max-width: 280px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sc-space-3, 12px); height: 44px; color: color-mix(in srgb, var(--sc-accent) 75%, var(--sc-fg-1)); }
      .gear i { display: block; min-width: 0; height: 44px; }
      /* Kinds the stock does not hold yet: quiet invitations, one row. */
      .slots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 232px), 1fr)); gap: var(--sc-space-3, 12px); }
      .slot { display: flex; align-items: center; gap: var(--sc-space-3, 12px); min-width: 0; min-height: 64px; padding: var(--sc-space-2, 8px) var(--sc-space-4, 16px); border: 1px dashed var(--sc-border); border-radius: 8px; background: transparent; color: var(--sc-fg-1); font: inherit; font-size: 0.875rem; text-align: start; cursor: pointer; transition: border-color 160ms ease, background 160ms ease; }
      .slot svg { flex: none; width: 24px; height: 24px; color: var(--sc-fg-2); }
      .slot span { flex: 1; min-width: 0; }
      .slot b { display: block; color: var(--sc-fg-0); font-weight: 600; }
      .slot small { display: block; color: var(--sc-fg-2); line-height: 1.35; }
      .slot svg.go { width: 18px; height: 18px; color: var(--sc-accent); }
      .slot:hover { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 5%, transparent); }
      .slot:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .set, .lock { display: flex; flex-direction: column; gap: 2px; width: 150px; min-height: 56px; padding: 8px 10px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); color: var(--sc-fg-0); font: inherit; font-size: 0.8125rem; text-align: start; text-decoration: none; }
      .set small, .lock small { color: var(--sc-fg-2); font-size: 0.8125rem; }
      .set:hover, .lock:hover { border-color: var(--sc-accent); }
      .set.add { justify-content: center; border-style: dashed; color: var(--sc-accent); cursor: pointer; }
      .res { display: flex; flex-direction: column; gap: 12px; padding: 14px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); }
      .res header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; justify-content: space-between; }
      .res h3 { margin: 0; font: 600 1.1rem / 1.1 var(--sc-font-display, inherit); }
      .res header small { color: var(--sc-fg-2); }
      .spec { display: flex; align-items: flex-end; gap: 14px; height: 180px; padding: 0 4px; border-bottom: 1px solid var(--sc-border); overflow-x: auto; }
      .band { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; height: 100%; min-width: 52px; }
      .band b { font-size: 0.8125rem; }
      .band .bar { position: relative; width: 46px; height: calc(var(--h) * 0.7); min-height: 4px; border-radius: 4px 4px 0 0; background: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-bg-1)); overflow: hidden; }
      .band .bar.hit { background: var(--sc-accent); }
      .band .rh { position: absolute; inset: auto 0 0; height: var(--r); background: repeating-linear-gradient(135deg, transparent 0 5px, rgb(0 0 0 / .45) 5px 8px); border-top: 1.5px dashed var(--sc-bg-0); }
      .band.unk .bar { background: var(--sc-border); }
      .band small { color: var(--sc-fg-2); font-size: 0.8125rem; white-space: nowrap; }
      .stacks { display: flex; flex-wrap: wrap; gap: 8px; }
      .ghost, .tiers { display: grid; gap: 6px; padding: 10px; border: 1px dashed var(--sc-border); border-radius: 8px; }
      .ghost h3, .tiers h3 { margin: 0; font-size: 0.85rem; }
      .alt { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--sc-bg-1); color: var(--sc-fg-0); text-decoration: none; font-size: 0.8125rem; }
      .alt small { display: block; color: var(--sc-fg-2); }
      a.alt:hover { outline: 1px solid var(--sc-accent); }
      .codex-hits ul { flex-direction: column; flex-wrap: nowrap; gap: 6px; }
      .codex-hits li { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .codex-hits small, .codex-hits .wished { color: var(--sc-fg-2); }
      .tiers ul { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.8125rem; }
      .tiers a, .codex-tier, .second { color: var(--sc-accent); }
      .tiers small { color: var(--sc-fg-2); }
      .codex-tier { font-size: 0.8125rem; }
      .empty-area { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-3, 12px); padding: var(--sc-space-4, 16px); border: 1px dashed var(--sc-border); border-radius: 8px; }
      .empty-area p { margin: 0; flex-basis: 100%; }
      /* Docked in the phone bottom lane's transient row (shell/lane/phone-lane.ts): above the HQ page bar, toasts ride above it. */
      .selbar { position: sticky; bottom: var(--sc-lane-transient-bottom); z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-inline-end: var(--sc-fab-clear-inline, 0px); padding: 8px 12px; border: 1px solid var(--sc-accent); border-radius: 8px; background: var(--sc-bg-1); box-shadow: 0 10px 28px rgb(0 0 0 / .45); }
      .selbar svg { width: 16px; height: 16px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); grid-auto-rows: 112px; gap: 10px; align-content: start; }
      .tile { position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: 2px; min-width: 0; min-height: 0; overflow: hidden; padding: 10px 12px; border: 1px solid var(--sc-border); border-radius: 8px; background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 5%, var(--sc-bg-1)), var(--sc-bg-1)); color: var(--sc-fg-0); text-decoration: none; font: inherit; text-align: start; transition: border-color var(--sc-t-fast) var(--sc-e-out), transform var(--sc-t-fast) var(--sc-e-out); }
      /* The add tile is a native button inside a listitem wrapper that fills the grid cell (display: contents can drop the role). */
      .cell { display: flex; min-width: 0; }
      .cell > .tile { flex: 1; min-width: 0; }
      .tile.add { align-items: center; justify-content: center; border-style: dashed; border-color: color-mix(in srgb, var(--sc-accent) 50%, var(--sc-border)); background: color-mix(in srgb, var(--sc-bg-0) 60%, transparent); cursor: pointer; }
      .tile.add:hover { border-color: var(--sc-accent); transform: translateY(-1px); }
      /* The Hangar: a picture per ship, the flagship as the large one. */
      .grid.pads { grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); grid-auto-rows: 208px; grid-auto-flow: dense; gap: var(--sc-space-3, 12px); }
      .grid.pads .cell.ship { display: grid; }
      .grid.pads .cell.lead { grid-column: span 2; grid-row: span 2; }
      @container (max-width: 520px) { .grid.pads { grid-template-columns: minmax(0, 1fr); } .grid.pads .cell.lead { grid-column: auto; grid-row: auto; } .grid.pads .cell:has(> .add) { height: 72px; } .grid.pads { grid-auto-rows: auto; } .grid.pads .cell.ship { height: 208px; } }
      /* F2, a3-s10: Sammlung reads as an archive - a locker (handle bar, ruled front) per entry. */
      .grid.lockers { grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); grid-auto-rows: 130px; gap: 10px; }
      .grid.lockers .tile { justify-content: flex-start; padding: 28px 12px 12px; border-radius: 4px;
        background: linear-gradient(90deg, color-mix(in srgb, var(--sc-fg-2) 8%, transparent) 1px, transparent 1px) 0 0 / 12px 100%, var(--sc-bg-1); }
      .grid.lockers .tile::before { content: ''; position: absolute; left: 10px; right: 10px; top: 10px; height: 6px; border-radius: 3px; background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--sc-fg-2) 40%, transparent) 0 3px, transparent 3px 6px); pointer-events: none; }
      .grid.lockers .tile.add { background: color-mix(in srgb, var(--sc-bg-0) 60%, transparent); }
      .grid.lockers .tile.add::before { display: none; }
      .plus { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; border: 1.5px dashed color-mix(in srgb, var(--sc-accent) 60%, transparent); color: var(--sc-accent); }
      .plus svg { width: 22px; height: 22px; stroke-width: 2; }
      .add-t { font-size: 0.8125rem; color: var(--sc-fg-1); text-align: center; }
      .tile .nm { flex: none; font-size: 0.9rem; line-height: 1.2; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; padding-right: 3.2ch; }
      .tile .nm.tile-link { color: inherit; text-decoration: none; }
      .tile-link::after { content: ''; position: absolute; inset: 0; border-radius: 8px; }
      .tile-link:focus-visible { outline: none; }
      .tile-link:focus-visible::after { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
      .tile:has(.tile-link):hover { border-color: var(--sc-accent); transform: translateY(-1px); }
      .tile .qty { position: absolute; top: 8px; right: 12px; font: 700 1rem var(--sc-font-display, inherit); color: var(--sc-accent); pointer-events: none; }
      .tile .where { color: var(--sc-fg-2); font-size: 0.8125rem; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
      .hint { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 4px; min-height: 34px; color: var(--sc-fg-2); font-size: 0.8125rem; }
      /* On a ship picture the wish stands in the corner; with words beside it, it is a row of its own. */
      .cell.ship .hint:not(:has(> span)) { position: absolute; right: 4px; bottom: 4px; min-height: 0; }
      .nach svg { width: 18px; height: 18px; }
      .tile.focus { border-color: var(--sc-accent); box-shadow: 0 0 0 1px var(--sc-accent), 0 0 20px color-mix(in srgb, var(--sc-accent) 40%, transparent); animation: tile-focus 4s ease-in forwards; }
      @keyframes tile-focus { 70% { box-shadow: 0 0 0 1px var(--sc-accent), 0 0 20px color-mix(in srgb, var(--sc-accent) 40%, transparent); } 100% { box-shadow: none; border-color: var(--sc-border); } }
      .panel { padding: var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); }
      .panel h3 { margin: 0 0 6px; font: 600 0.95rem var(--sc-font-display, inherit); color: var(--sc-fg-1); }
      .empty { display: flex; align-items: center; gap: var(--sc-space-3, 12px); flex-wrap: wrap; }
      .empty small { color: var(--sc-fg-2); flex-basis: 100%; }
      .ring { width: 28px; height: 28px; border-radius: 50%; border: 2px dashed color-mix(in srgb, var(--sc-accent) 50%, transparent); }
      .foot { display: flex; align-items: center; gap: var(--sc-space-3, 12px); min-height: 40px; }
      .foot svg { width: 18px; height: 18px; }
      .ticker-room { flex: 0 0 min(300px, 30%); }
      .shared-slot { display: block; flex: 1; min-width: 0; }
      .pager { margin-left: auto; display: inline-flex; align-items: center; gap: var(--sc-space-1, 4px); }
      .pg { color: var(--sc-fg-2); font-size: 0.82rem; margin-right: 4px; }
      @media (pointer: coarse) { .tab, .chip, .chip.sub, .tog, .mode button, .bay, .wishes { min-height: 48px; } }
      @media (max-width: 1023px) { .ticker-room { display: none; } }
      @media (max-width: 599px) {
        .place { margin-left: 0; }
        .bays { flex-wrap: wrap; }
        .bay { flex-basis: 30%; }
        .head-r { margin-left: 0; flex-basis: 100%; justify-content: flex-start; }
      }
      @media (prefers-reduced-motion: reduce) { .slot { transition: none; } .tile { transition: none; } .tile.focus { animation: none; } }
    `;

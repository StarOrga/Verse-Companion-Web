import { Air, FireworkShow, Launch } from '../firework-show';
import type { HolidayId } from '../holidays';
import { ChristmasShow } from './christmas.show';
import { EasterShow } from './easter.show';
import { HalloweenShow } from './halloween.show';
import { LunarShow } from './lunar.show';
import { PatrickShow } from './patrick.show';
import { ValentineShow } from './valentine.show';

const SHOWS: Readonly<Record<HolidayId, new (launch: Launch, rnd?: () => number, air?: Air) => FireworkShow>> = {
  newYear: FireworkShow,
  lunar: LunarShow,
  valentine: ValentineShow,
  patrick: PatrickShow,
  easter: EasterShow,
  halloween: HalloweenShow,
  christmas: ChristmasShow,
};

/** The show a holiday puts on. */
export const showOf = (holiday: HolidayId, launch: Launch, air?: Air, rnd: () => number = Math.random): FireworkShow => new SHOWS[holiday](launch, rnd, air);

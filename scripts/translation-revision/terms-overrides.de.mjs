// Hand corrections of the German term base (review of the model's decisions, 2026-12-10).
// Key: the word lower-cased. Value: the replacement in the form of the word, '' to keep the word,
// or a choice by context ("A (when) / B (when)", "=" in it: keep the word there).
// Applied by 3-terms.mjs after the model's decisions, on every run.

export const OVERRIDES = {
  // "Wahl" reads like an election; the noun of the action is "Auswahl".
  'auswählen': 'Auswahl',
  // One stem, one decision: "vernichten" is natural German without an umlaut. The ship class
  // (Zerstörer) and the self-destruct stay.
  'zerstört': 'vernichtet',
  'zerstören': 'vernichten',
  'zerstöre': 'Vernichte',
  'zerstörung': 'Vernichtung',
  'fahrzeugzerstörung': 'Fahrzeugvernichtung',
  'teamfahrzeugzerstörung': 'Teamfahrzeugvernichtung',
  'töten': 'ausschalten / eliminieren / erledigen (whichever fits the box)',
  'töte': 'Eliminiere / Erledige',
  'getötet': 'erledigt / ausgeschaltet',
  'zurücksetzen': 'Reset',
  'vorräte': 'Nachschub',
  'vorräten': 'Nachschub',
  'lebensmittelvorräte': 'Proviant',
  // The game's "Hat" items are caps; a "Hut" has a brim.
  'mütze': 'Kappe (hat, cap) / Beanie (beanie)',
  'foundation-festival-mütze': 'Foundation-Festival-Beanie',
  // A suit is not armour.
  'novikov-erkundungsrüstung': 'Novikov-Erkundungsanzug',
  'zeus-erkundungsrüstung': 'Zeus-Erkundungsanzug',
  'pembroke-erkundungsrüstung': 'Pembroke-Erkundungsanzug',
  'microid-kampfrüstung': 'Microid-Kampfanzug',
  'microid-kampfrüstungsarme': 'Microid-Kampfanzug-Arme',
  'microid-kampfrüstungsbeine': 'Microid-Kampfanzug-Beine',
  'microid-kampfrüstungstorso': 'Microid-Kampfanzug-Torso',
  'microid-kampfrüstungshelm': 'Microid-Kampfanzug-Helm',
  'körperrüstung': 'Panzerung',
  'ausrüstung': 'Loadout (loadout) / Equipment (equipment, gear) / Munition (ordnance)',
  'ausrüstungslager': 'EQUIPMENT-LAGER',
  'ausrüstungsmanager': 'Equipment-Manager',
  'ausrüsten': 'anlegen (put an item on) / = (otherwise)',
  'schütze': 'Sichere (imperative of protect) / Gunner (the gunner)',
  'körper': 'Leiche (a dead body) / = (otherwise)',
  'grüßen': 'Anfunken (hail) / = (greet)',
  'benötigt': 'gesucht (needed, wanted) / erforderlich (required)',
  'persönliches': 'Eigenes (your own) / Privates (private belongings)',
  'persönliche': 'Eigene (your own) / Private (private belongings)',
  'persönlicher': 'Eigener (your own) / Privater (private belongings)',
  'persönlichen': 'eigenen (your own) / privaten (private belongings)',
  'übergang': 'Fade (a haircut) / = (otherwise)',
  'täuschkörper': 'Countermeasures / CM (tight space)',
  'nächste': 'Weiter (a Next button) / = (otherwise)',
  'luftunterstützung': 'Luftdeckung',
  'vorübergehend': 'Zeitweise',
  'scharfschützengewehr': 'Sniper-Gewehr',
  'laser-scharfschützengewehr': 'Laser-Sniper-Gewehr',
  // The plural keeps its umlaut where the singular has none: "Auftrag"/"Missionen" would be two terms.
  'aufträge': '',
  'aufträgen': '',
  'aufzüge': '',
  'hangaraufzüge': '',
  // "Reste" is leftovers, not remains.
  'überreste': '',
};

/** Rules over a word family: [test, replacement of the word]. */
export const RULES = [
  [/-mütze$/i, (w) => w.replace(/Mütze$/, 'Kappe').replace(/MÜTZE$/, 'KAPPE')],
];

# Verse Data Uploader

Lokaler P4K-Scanner mit Live-Progress, Quality-Score und gegenseitig-verifiziertem
Upload zur Web-App. Eigenständiges Desktop-Tool, getrennt von der Haupt-App
(„Verse Companion").

## Status

**Phase 1 (Foundation) — implementiert.** Seit 0.33.0 als One-Screen Guided Run,
heute **vertikal geschnitten**: Schritt-Schiene Installation → Codex →
Silhouetten → 3D-Modelle → Fertig. Jeder mittlere Schritt ist ein eigener Screen
und bringt EIN Thema komplett von der Data.p4k bis auf den Server, bevor der
nächste beginnt:

| Schritt | bauen | hochladen |
|---|---|---|
| Codex | Daten extrahieren | Bundle · Einträge (Build geht live) |
| Silhouetten | Umrisse bauen | an denselben Codex-Build hängen (`mode: 'silhouettes'`) |
| 3D-Modelle | Modelle bauen | Modelle hochladen |

Die schwere lokale Arbeit kommt so in drei getrennten Blöcken statt einem langen,
und jedes Thema ist auf der Website, sobald sein Schritt durch ist. Nach einer
erfolgreichen Extraktion folgt der Upload automatisch (angemeldet vorausgesetzt;
sonst bietet der Fuß „Anmelden & hochladen“). Pro Lauf gibt es einen Chip:
⏻ "Wenn fertig": Offen lassen / Beenden / PC herunterfahren — die letzte Wahl
wird gemerkt, „PC herunterfahren“ nie. Wie viel vom PC ein Lauf nehmen darf,
regelt das **Performance-Dock** am unteren Fensterrand (siehe unten).

Neue Spiel-Patches lädt der Uploader immer selbst hoch, sobald er läuft und
eine Sitzung besteht — einen Schalter dafür gibt es nicht. Beim Windows-Start
(`--hidden`) sofort, ist nichts Neues da, beendet er sich gleich wieder (außer
„bleibt danach offen“); öffnest du ihn selbst, zeigt ein eigenes Banner
(`#patch-banner`, nicht das Update-Banner) 120 s Countdown mit „Jetzt
hochladen“ / „Abbrechen“ (gilt bis zum nächsten Start). Liegt eine neue
Uploader-Version bereit, kommt sie zuerst: dasselbe Banner zählt 120 s bis zur
Installation („Jetzt installieren“ / „Abbrechen“), die neue Version startet von
selbst und zählt dann zum Upload; solange ein Update gesucht oder geladen wird,
wartet der Upload (`lib/launch-countdown.ts`). ⚙ (Ctrl+,) ist ein Satz
mit drei Lücken: Start (mit Windows — Default bei Neuinstallation / nur, wenn
du ihn öffnest), Leistung für selbst gestartete Läufe (Start-Preset, Default
„Ausgewogen“, nie über die Dock-Grenzen gespeichert; unterbricht ein
Uploader-Update einen Lauf, geht es danach mit der Leistung von vorher weiter,
`lib/update-carry.ts`) und „danach“ (offen /
beenden / herunterfahren); darunter App-Chips (Sprache, ✕ in den Tray,
Fehlerberichte, Update-Ring nur Admin).
Konzept: `docs/concepts/2026-09-20-data-uploader-one-screen.html` (Runden 1–3 + Abschlussbericht).
Lauffähiger Electron-Shell mit Discovery-Cascade (3-Stufen: RSI-Launcher-Config →
FS-Scan → Manual), Performance-Dock mit Governor, OAuth-Loopback + Release-Token-Header,
i18n (DE/EN).

## Quick start

```bash
# Erstmal Deps installieren
npm install

# Dev-Modus (Electron + Vite-HMR)
npm run dev

# Build (production)
npm run build

# Tests (Vitest)
npm test

# Windows-Installer + Portable
SC_RELEASE_TOKEN=<release-uuid> npm run package:win
```

`npm run dev` läuft mit eigenem userData-Verzeichnis (`<userData>-dev`, siehe
`src/main/dev-user-data.ts`): eigener Single-Instance-Lock, eigene Settings,
Session und Job-Datei. Ein installierter Uploader im Tray blockiert den
Dev-Start deshalb nicht mehr (#632) — eine Dev-Sitzung muss sich aber einmal
separat anmelden.

## Architektur

```
src/
├── main/         # Electron-Hauptprozess
│   └── index.ts  # Fenster + IPC-Handler + OAuth-Server
├── preload/      # Sichere IPC-Bridge zum Renderer
│   └── index.ts
├── renderer/     # Browser-UI (SCC-Brand-Theme) — ein Bildschirm, geführter Lauf
│   ├── index.html         # Shell: Kopfstreifen (Schiene, Verbindungs-Chip, ⚙), Bühne, Bodenleiste
│   ├── main.ts            # State + IPC + startRun(plan) + Extract/Upload-Engine
│   ├── steps/             # install (Startrampe + Start), done, category-bars, upload-stages (Zeilen je Schritt)
│   ├── shell/             # step-rail, chevrons (nur vor dem Start), bottom-strip
│   ├── resource-dock.ts   # Performance-Dock: Tachos für CPU / RAM / Disk / GPU (Taste T)
│   ├── when-done-chip.ts  # ⏻ Wenn fertig
│   ├── settings-dialog.ts # ⚙ als Satz (Start · Leistung · danach) + App-Chips (Sprache, Tray, Fehlerberichte, Ring)
│   ├── countdown-banner.ts # Start-Countdown-Banner: 120 s bis zum Uploader-Update, dann bis zum Upload
│   ├── connection-popover.ts · log-drawer.ts · keymap.ts
│   ├── progress.ts        # Progress-Karte (unverändert)
│   └── styles.css
├── lib/          # Domain-Logic (im Main-Prozess geladen)
│   ├── discovery.ts       # 3-Stufen-Cascade
│   ├── performance.ts     # alte Profil-Definitionen + ETA (nur noch für sc:estimate)
│   ├── resource-limits.ts # Ressourcen-Grenzen: Skalen, Voreinstellungen, Worker-Zahl
│   ├── extractor.ts       # P4K-Pipeline
│   ├── validator.ts       # Quality-Score
│   ├── oauth.ts           # Loopback-OAuth-Flow
│   ├── uploader.ts        # POST mit Release-Token-Header
│   ├── release-token.ts   # Build-Time-Constant
│   └── i18n.ts            # Translation-Loader
└── i18n/
    ├── de.json
    └── en.json
```

## Performance-Dock (CPU · RAM · Disk · GPU, live)

Die drei Tempo-Profile (Minimal / Standard / Maximal) sind ersetzt. Sie stellten
nur Worker-Zahl und Prioritätsklasse ein — und keiner der beiden Hebel erreicht
das, was PCs lahmgelegt hat: die **Disk**. Auch auf „Minimal“ las die Extraktion
die P4K so schnell, wie das Laufwerk konnte; Disk 100 %, Windows hing mit.

Jetzt hat jede Ressource ihre eigene Grenze, auf einer Skala, die aus dem PC
abgeleitet ist (`src/lib/resource-limits.ts`):

| Ressource | Skala | Durchsetzung |
|---|---|---|
| Prozessor | 0–100 % der ganzen Maschine, Grenze max. **90 %** | harte CPU-Grenze per Windows **Job Object** um den ganzen Sidecar-Baum |
| Arbeitsspeicher | Gesamt-RAM − 2 GB für Windows; belegt von anderen Programmen + Uploader-App wird live abgezogen | bestimmt die Worker-Zahl, auch während Silhouetten und 3D laufen (ein hartes Commit-Limit würde Allokationen scheitern lassen und den Lauf abstürzen) |
| Disk lesen / schreiben (MB/s), Disk-Zugriffe (/s) | Laufwerksklasse der Data.p4k (NVMe / SATA-SSD / HDD, per `Get-PhysicalDisk`) | Governor pausiert den Baum genau so lange, bis das Budget wieder im Plus ist (Duty-Cycle, 250 ms Auflösung) |
| Grafikkarte | 0–100 % Anteil der GPU (`gpuPct`; Beim Spielen 0 = aus, Ausgewogen 80, Volle Leistung 100) | `gpuPct` 0 oder keine GPU erkannt (`Win32_VideoController`, einmal pro Sitzung) → `SC_USE_GPU=0`; sonst `SC_USE_GPU=1` plus `SC_GPU_SHARE`: Silhouetten-Raster und Loch-Prüfung pausieren nach jeder GPU-Einheit im Verhältnis zur Grenze (`python/sc_extract/gpu_share.py`, max. 2 s). Windows kennt keine harte GPU-Grenze, der Wert kann kurz darüber liegen. Ein altes `useGpu: false` wird bei eigenen Werten zu 0, die Voreinstellungen bringen ihren GPU-Wert mit |

- **Tacho** (Segmentkranz): die große Zahl und die kleine Spitze zeigen die
  **Gesamtlast des PCs** wie im Task-Manager. Die Segmente sind blau bis zum
  Anteil des **Uploaders** (Lauf samt Kindprozessen plus die App selbst), weiß
  bis zur Gesamtlast (andere Programme), dunkel der freie Rest; darunter die drei
  Werte mit Einheit. Der blaue Griff außen ist die Grenze — sie bremst nur den
  Lauf, Blau kann sie also um den Anteil der App überschreiten. Die Gesamtlast liefert
  `python/sc_extract/sysmon.py` (Windows-Leistungsindikatoren über
  `PdhAddEnglishCounterW`, also sprachunabhängig; CPU = Summe der Prozesszeilen,
  `\Process(_Total)` minus `\Process(Idle)`, wie die Prozessliste im Task-Manager; Rückfall
  auf `% Processor Time`, dann auf die `os.cpus()`-Schätzung, wenn ein Sample älter als 3,5 s ist). Er läuft nur, solange der Sampler tickt (sichtbares
  Fenster oder laufender Job).
- **Laufwerke**: `sysmon.py` liest zusätzlich jedes physische Laufwerk
  (`\PhysicalDisk(*)`: Aktivzeit = 100 − `% Idle Time`, Antwortzeit,
  Lesen/Schreiben, Zugriffe). Das Dock zeigt das **Spiel-Laufwerk** (die
  Installation) und das **Arbeitslaufwerk** (wohin der Lauf schreibt, heute
  `<Installation>/.sc-companion-extracts`, also meist dasselbe — dann eine
  Zelle mit Rolle `both`). Der Anteil des Laufs ist pro Prozessbaum gemessen,
  nicht pro Laufwerk: bei zwei Laufwerken zählen seine Lesezugriffe zum
  Spiel-, seine Schreibzugriffe zum Arbeitslaufwerk (Vertrag in
  `src/lib/drive-load.ts`). Die Laufwerk-Karte schaltet per Umschalter
  Lesen / Schreiben / Zugriffe um; vorausgewählt ist beim Aufklappen die
  Grenze, die den Lauf gerade bremst. Die Skala wächst mit dem höchsten je
  gemessenen Wert (`diskScaleTop`) und schrumpft nie.
- **GPU**: `sysmon.py` liest `GPU Engine(*)\Utilization Percentage`
  (Task-Manager-Logik: je Engine-Typ über die Prozesse summiert, gesamt = der
  höchste Typ), `GPU Adapter Memory(*)\Dedicated Usage` und
  `GPU Process Memory(*)\Dedicated Usage`. Den Uploader-Anteil trennt es über
  die PID-Liste, die Main per stdin schickt (`{"type":"pids","pids":[…]}`, bei
  jeder Änderung); die VRAM-Größe liest Main aus der Registry
  (`HardwareInformation.qwMemorySize`). Die GPU-Karte schaltet Auslastung /
  VRAM um und zeigt „GPU aus“ (Griff ganz links) bzw. „Keine GPU erkannt“.
- **Governor** (`python/sc_extract/governor.py`): ein kleiner Prozess pro
  laufendem Sidecar (`main/resources.ts` startet ihn in `registerJob`). Er legt
  den Sidecar in ein Job Object — jeder Worker, `cgf-converter` und der
  glTF-Worker entstehen danach darin —, setzt Idle/BelowNormal-CPU-, sehr
  niedrige/niedrige I/O- und niedrige Speicher-Priorität, misst CPU/RAM/I/O
  über die Job-Accounting-Zähler und meldet einmal pro Sekunde einen Messwert.
  Grenzen kommen als JSON-Zeilen über stdin und wirken **sofort**, mitten im
  Schritt. stdin zu (Uploader weg) = alles fortsetzen und beenden — ein
  angehaltener Baum bleibt nie zurück.
- **Main ist die Quelle der Wahrheit** (`main/resources.ts`), gespeichert in den
  Settings (`resourceLimits`; das alte `speedProfile` wird beim ersten Start
  auf die passende Voreinstellung abgebildet). Der Renderer spiegelt nur.
- **Dock** (`renderer/resource-dock.ts`): eingeklappt eine Zeile, je Ressource
  eine LED-Reihe (blau / weiß / dunkel) und „41 % von 100 %“ (Uploader von
  gesamt, immer in Prozent; die GPU-Zelle nur bei `gpuPct` > 0). Ausgeklappt
  (Taste T) gleich große Karten: Tacho, Umschalter-Zeile, Phasen-Punkte; der
  Griff wird gezogen oder per Pfeiltasten gestellt. Voreinstellungen „Beim Spielen“ / „Ausgewogen“ / „Volle Leistung“
  füllen nur die Regler.
- **Geschätzte Dauer** (`lib/run-estimate.ts`, `renderer/run-eta.ts`): der
  Dock-Reiter zeigt „noch ca. 25 min“, jede Voreinstellung ihre eigene Zahl
  („Ausgewogen ca. 25 min“). Der laufende Schritt zählt nach seinem gemessenen
  Tempo (Schienen-Prozent über Zeit, ab 30 s und 2 %), davor und für die
  folgenden Schritte gilt die Dauer des letzten fertigen Laufs auf diesem PC
  (`localStorage` `sc.runEstimate.steps`). Andere Stufen sind über die Worker-Zahl
  hochgerechnet (Amdahl, 60 % parallel) — deshalb „ca.“. Ohne ehrliche Grundlage
  (erster Lauf, noch kaum Fortschritt) steht keine Zahl da.
- **Upload-Schleifen** (Catalog-Chunks, Livery-PUTs) laufen im Main-Prozess, nicht
  im Sidecar; sie pausieren bei kleiner CPU-Grenze kurz zwischen den Work-Units
  (`pacer()`), nie mitten in einem Request.
- Live-Messwerte gibt es nur, solange ein Lauf läuft oder ein sichtbares
  Fenster zusieht — das Tray-Idle-Budget bleibt bei null periodischer Arbeit.
- Außerhalb von Windows gibt es keinen Governor; dort wirkt nur die Worker-Zahl,
  und das Dock sagt das.

## Nichts doppelt: Caches über Läufe und Patches

Ein Lauf liest und baut jede Sache genau einmal — und was sich seit dem letzten
Patch nicht geändert hat, gar nicht. Jeder Cache ist **inhaltsbasiert** (Bytes
der gelesenen P4K-Dateien + Hash des erzeugenden Codes/Werkzeugs); was sich
nicht beweisbar gleicht, wird neu gebaut.

| Was | Wo | Schlüssel |
|---|---|---|
| Vorschaubilder (DDS → WebP) | `.sc-companion-extracts/preview-cache/` | DDS-Bytes + Ausgabe-Einstellungen; auf den aktuellen Satz beschnitten |
| Silhouetten | `.sc-companion-extracts/silhouette-cache/` | Mesh + `.cgam` + Tuning + Rezept; auch „leer“ (`.empty`) und „nicht umwandelbar“ (`.bad`) werden gemerkt; Einträge älterer Rezepte werden gelöscht |
| 3D-Hüllen | `skins-<patch>/<ship>/skins.json` (`hull_src`) | Hülle + `.cgam` + Lack-`.mtl` + Pipeline-Tag + Budget-Einstellungen |
| 3D-Teile, Interieur | `skins-<patch>/_parts`, `_interiors` (+ Index-`src`) | dieselbe Art Schlüssel, gesucht wird nach Inhalt (`src:<Schlüssel>`), nicht nach Pfad: ein Mesh mit zwei Materialien hat zwei Einträge; ein neuer Patch-Ordner wird aus dem vorigen per Hardlink vorbefüllt |

Der Pipeline-Tag (`python/sc_extract/build_cache.py`) umfasst das Rezept
(`lib/build-recipes.ts`; ohne Host den Python-Code des 3D-Pfads), das cgf-converter-Binary und die vom Host übergebenen Versionen
von gltf-transform/meshoptimizer (`--cache-salt`). Beide Cache-Ordner neben den
Extrakten überleben jede Aufräum-Runde (`PERSISTENT_CACHE_DIRS` in
`main/cleanup.ts`). Er gilt für jeden Lauf, auch wenn kein Schiff mehr zu bauen
ist: Bis 0.91.2 fehlte er dann, und jeder Neustart mit fertigen Schiffen baute
alle Waffen-, Item- und Rüstungsteile neu. So abgelegte Teile werden einmalig
übernommen (`UNVERSIONED_OK_FOR` in `assets3d/parts.py`). Baut ein Schritt viel
und kommt nichts Neues heraus, meldet er es selbst (`repeat_work`).

Außerdem bewusst **nicht** mehr getan:
- **Kein Roh-Dump aller DataCore-Records** (`records/`, hunderttausende
  JSON-Dateien): nichts liest ihn, er wurde nach dem Upload gelöscht — und war
  die größte Plattenlast eines Laufs. Der Host übergibt `--skip-generic`;
  `records_total` wird weiterhin gezählt.
- Silhouetten lesen jedes Mesh einmal (nicht bis zu dreimal pro Eintrag) und
  konvertieren jedes **distinkte** Mesh einmal, parallel (Threads nach
  Ressourcen-Grenze). Groß-/Kleinschreibungs-Suche in der P4K ist ein Index
  statt eines linearen Durchlaufs über 1,37 Mio. Einträge pro Fehltreffer.

Bewusst offen: Schiffshüllen werden für Silhouette (ohne `.mtl`) und 3D-Modell
(mit `.mtl`) je einmal konvertiert — beide Ergebnisse sind gecacht, so dass das
nur bei einer geänderten Hülle anfällt. Vorschaubilder liegen serverseitig pro
Build (`codex-previews/<build>/…`) und gehen deshalb jeden Lauf neu hoch; das
inhaltsbasiert zu machen bräuchte eine Änderung an Edge-Function und Website.

## Pause, Fortsetzen & Fehlertoleranz

Ein Voll-Upload läuft Stunden und besteht aus tausenden Requests. Beides —
„der Operator will anhalten" und „ein Request geht schief" — darf den Lauf
nicht wegwerfen.

- **Pause wirkt auf zwei Wegen**, weil es zwei Arten von Arbeit gibt. Unsere
  eigenen Schleifen (Catalog-Chunks, Skin-PUTs) prüfen zwischen den Work-Units
  `PauseControl.checkpoint()` und rollen sauber aus. Der **3D-Skin-Build** ist
  dagegen ein Python-Kind, das stundenlang niemanden fragt — `sc:upload:pause`
  killt es deshalb aktiv (`interruptLocalSkinBuild`). Das ist unbedenklich,
  weil `skin_export_app` die `skins.json` eines Schiffs erst nach dessen
  vollständigem Export schreibt und `--skip-existing` genau darauf keyt: beim
  Fortsetzen wird nur das eine angefangene Schiff neu gebaut.
- **Fortsetzen, bevor die Pause gegriffen hat**, nimmt sie zurück: der Lauf
  behält sein `PauseControl` und arbeitet weiter. Rollt er schon aus, startet
  ihn der Renderer danach vom gespeicherten Stand neu
  (`mustRestartAfterUnwind`). Ein ausgerollter Lauf wird nie als fertig verbucht.
- **Transiente Serverfehler beenden keinen Lauf.** Jeder `ingest-catalog`-Request
  wird bei einem vorübergehenden Fehler mit exponentiellem Backoff wiederholt
  (5 Versuche). Meldet Postgres dagegen ein abgebrochenes Statement
  (`503 ingest_timeout`, bzw. das rohe `canceling statement …` einer älteren
  Function), hilft Wiederholen nie — der **Batch wird halbiert** und beide
  Hälften gehen raus. Die reduzierte Größe gilt für den Rest der Phase weiter.
  Alle Ops sind idempotente Upserts, das Aufteilen kostet also nichts.
- **Ein Spiel-Update überholt einen unterbrochenen Upload.** Solange das Fenster
  offen ist, liest der Uploader die Installationen alle 10 s neu (Build-Nummer,
  nicht nur x.y.z). Gehört der Job zu einem ersetzten Build, werden Job-Datei und
  Extrakt lokal gelöscht, auf dem Server nichts. Solange der RSI-Launcher laut
  seinem Log noch an der Data.p4k schreibt, startet und verwirft der Uploader
  nichts (`lib/launcher-update.ts`, `jobInstallFit` in `lib/resume-compat.ts`).
- **Fertige Sprachen verlassen die Datenbank sofort (ab 0.91.2).** Nach der letzten
  Zeile einer Sprache ruft der Uploader `locale_stage` mit deren Zeilenzahl auf. Nur
  wenn die Datenbank genau so viele Zeilen hat, legt der Server die Sprache in R2 ab
  und löscht ihre Zeilen; sichtbar wird sie erst mit `finalize`. Kennt die Function den
  Schritt nicht oder scheitert er zweimal, läuft der Upload ohne ihn weiter und die
  Texte werden wie bisher nach `finalize` veröffentlicht.
- **Ein gescheiterter Codex-Schritt bleibt fortsetzbar.** Der Job wird als
  `error` markiert, aber weder die Job-Datei noch das `out_dir` werden gelöscht
  — „Upload fortsetzen" macht am gespeicherten Cursor weiter. Aufgeräumt wird
  ausschließlich nach einem vollständig bestätigten Lauf.

**Grenze für automatische Versuche.** Bleiben 3D-Hüllen oder Silhouetten unvollständig
(ein Schiff, Paket oder Umriss lässt sich nicht bauen, oder der Server lehnt es
endgültig ab), versuchen es automatische Läufe dreimal je Spiel-Build und Uploader-Version. Danach lassen sie den Teil aus,
nennen beim Start, was fehlt, und geben den Extrakt zum Aufräumen frei; bis dahin
bleibt er liegen, solange Hüllen oder Silhouetten offen sind. Ein Lauf, den Download,
Netz, Server, Anmeldung oder die Kostensperre aufhält, zählt nicht mit, und ein von
Hand gestarteter versucht immer alles erneut. Kein Grund für einen neuen Versuch sind
Schiffe ohne Hardpoint-Anker und Meshes, die der Konverter nachweislich nicht kann.

## Unveränderte Subthemen überspringen

Jeder Kategorie-Balken ist ein **Subthema** (Strings, Schiffe, Komponenten,
Waffen, Items, Codex-Extras, Silhouetten, 3D-Hüllen — `src/lib/subthemes.ts`).
Der Server führt pro Kanal + Patch + Build (`build_manifest.id` →
`RequestedP4ChangeNum`) mit, welches Subthema mit welcher **Revision**
hochgeladen wurde (`uploader_subtheme_uploads`, RPCs
`list_uploader_subthemes` / `record_uploader_subthemes`). Vor dem Lauf
vergleicht der Uploader diese Liste mit seinen eigenen Revisionen und lässt
alles weg, was schon aktuell ist; ist nichts offen, startet keine Extraktion.

- **Konservativ:** unbekannter Build, nicht lesbare Liste oder der Schalter
  „Alles neu erzwingen“ im Installieren-Schritt → nichts wird übersprungen.
  Eine Zeile wird erst geschrieben, wenn ein Subthema vollständig angekommen ist.
- **Revisionen werden von Hand erhöht**, sobald eine Änderung ändert, was ein
  Subthema auf den Server legt. `scripts/check-subtheme-revisions.mjs` (PR-Job
  in `data-uploader-build.yml`) lehnt einen Branch ab, der die `sources` eines
  Subthemas ändert, ohne dessen Revision zu erhöhen — außer ein Commit trägt
  `Subtheme-Unchanged: <keys>` (oder `all`).
- Die fünf Codex-Kategorien teilen sich eine Extraktion: ist eine davon offen,
  wird voll extrahiert und nur der Upload der übrigen gespart.

## Idle behaviour (tray, no job)

With no job running and the window closed, the uploader does no periodic work:
the only timers are the 6 h update poll and the job-scoped watchdog / progress
ticker. The budget, summed over all uploader processes (main, renderer, GPU,
network service), 5 min after an autostart:

| Metric | Budget |
|---|---|
| Write operations (`Win32_Process.WriteOperationCount`) | < 50 per 30 s |
| Written bytes (`WriteTransferCount`) | < 10 KB/s |
| `%APPDATA%/@sc-companion/data-uploader/logs/main.log` | +0 bytes over 5 min |

Those counters include pipe/IPC traffic, not only disk. That is how 0.35.1 blew
the budget (~4,170 writes / 4.6 MB per 30 s) without writing a single file: the
autostart (`--hidden`) never showed the window, and a never-shown BrowserWindow
still reports `visibilityState: 'visible'`, so the infinite connection-dot pulse
kept the renderer and GPU process exchanging frames. The hidden start now calls
`hide()` explicitly on `ready-to-show` (`src/lib/window-visibility.ts`), which
stops rendering — the same state a window closed via X was already in.
`paintWhenInitiallyHidden: false` does not achieve this on Electron 44.

Check it with the probe (Windows; stops a running uploader, launches it with
`--hidden`, exits 1 over budget):

```bash
npm run test:idle-io                                   # installed app
npm run test:idle-io -- --attach --warmup 0 --window 30  # the instance already running
npm run test:idle-io -- --exe node_modules/electron/dist/electron.exe --app .  # unpackaged out/ build
```

`test/idle-io.spec.ts` guards the hidden-start `hide()` and the budget maths in
the regular `npm test` run.

## Security-Modell (Iter 2 · § B2)

1. **Loopback-OAuth**: App startet HTTP-Server auf 127.0.0.1 (Port 46800–46899),
   öffnet Browser bei `<web-base>/apps/uploader/auth?cb=<loopback>&state=<csrf>`,
   User loggt sich ein, die Seite schickt das Token per Form-POST an den Loopback.
2. **Release-Token-Header**: Beim Upload sendet die App
   `X-SC-Release-Token: <build-injected-uuid>`. Server prüft gegen
   `desktop_releases.release_token`-Allowlist. Mismatch = HTTP 403 (Update-Feed: 401).

Beide müssen passen — sonst kein Upload.

## CI / Distribution

- GitHub-Actions baut auf Tag-Push einen Windows-x64-Build.
- Artefakte werden als GitHub-Release-Assets hochgeladen (Source-Repo und
  `StarOrga/Verse-Companion-Binaries`).
- CI erzeugt den `release_token` pro Build (env-var), legt die
  `desktop_releases`-Row selbst an und setzt den Alpha-Ring darauf.

Siehe `.github/workflows/data-uploader-build.yml`.

## Testing

- `vitest` für Unit-Tests von `lib/*` (lauffähig ohne echte P4K).
- **Real-P4K-Tests sind manuell** (siehe Open Question #2 im Concept-Final-Report):
  Jeremy verifiziert pro Release einmal mit echter Live-Channel `Data.p4k`.

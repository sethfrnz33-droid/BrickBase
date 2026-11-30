# Brick ECU — Website and technical documentation

Public website for the 121-pin Big Brick ECU and the separate BrickOS wireless adapter. C$799 fully equipped, with eight onboard IGBT ignition drivers and 256 MB SD logging included; no optional hardware configurations. Previous 94-pin wiring references are retired.

## Site structure

The storefront and the technical manuals are separate static pages. No framework or build dependencies are needed.

| Route | Purpose |
| --- | --- |
| `/index.html` | Product selector only; separate ECU and adapter storefronts |
| `/ecu.html` | Existing Big Brick editorial overview |
| `/products/brickos.html` | Adapter product overview and target price |
| `/docs/brickos.html` | External adapter manual, client devices and third-party ECU compatibility |
| `/docs/brickos-downloads.html` | Adapter release catalogue and official third-party downloads |
| `[retired Mini Brick path]` | Mini Brick in-development preview and planned specifications |
| `/products/big-brick.html` | Big Brick sales page |
| `/docs/index.html` | Big Brick ECU documentation hub |
| `/docs/big-brick.html` | Big Brick hardware specifications |
| `[retired Mini Brick documentation]` | Mini Brick hardware specifications |
| `/docs/big-brick-pinout.html` | 121-pin wiring status (cavity assignments pending) |
| `/docs/research-status.html` | Field-by-field engine research progress and missing-evidence filters |
| `/docs/compatibility.html` | Cascading text-only engine finder with 237 named/pattern/research entries across 22 manufacturers |
| `/docs/visual-library.html` | Original full-size Big Brick connector A/B/C posters only |
| `/docs/planning.html` | Documentation and verification planning |
| `/docs/software.html` | Wi-Fi, TunerStudio, logging and firmware features |
| `/docs/downloads.html` | Official TunerStudio MS downloads/registration and upstream Big Brick Proteus F7 / Mini Brick MRE F4 firmware ZIPs |

### Documentation navigation

The `/docs/index.html` landing page is organized by user task (engine lookup, 94-pin connector lookup, Big/Mini specifications, tuning, installation planning and original connector posters), with keyword search and `/` keyboard focus shortcut. Documentation detail pages use `/docs/docs.css` for a lighter content hierarchy and grouped sticky/sidebar navigation; `/docs/docs-ui.js` generates on-page section jump links. On narrow screens the navigation is horizontally scrollable. The original connector posters remain unchanged and appear *before* the searchable pin table on the pinout page.

### Shared files

- `site.css` — base responsive site layout and legacy retro-blue styles.
- `field-console.css` — legacy interface and responsive component styles.
- `guide-theme.css` — final site-wide charcoal and blue-gray visual theme derived from the installation guide; loaded after legacy styles and embedded page styles.
- `site.js` — navigation and reveal animations.
- `pinout.js` — developer-provided Big Brick pin data; filters and copy function.
- `docs/assets/full-pinout-connector-{a,b,c}.svg` — illustrated full-page connector/pin tables sourced from `pinout.js`.
- `docs/engine-finder-data.js` — the original 170 engine research records.
- `docs/engine-finder-expansion.js` — 67 additional research records, reaching 237 total.
- `docs/engine-confidence-v2.js` — seven separate Big/Mini engineering screening layers and evidence-coverage checks.
- `docs/engine-finder.js` — searchable manufacturer/family/engine list with Piklopedia-style expandable source, wheel and wiring research sections and shareable engine deep links.
- The five obsolete engine SVG sheets and five obsolete engine HTML pages were deliberately removed and replaced by the finder. Physical connector posters were retained.
- `assets/` — original supplied PCB and vehicle photographs.

### Product separation

Big Brick is a standalone engine controller with BrickOS integrated, including its own wireless tuning and client interfaces. It is not a bridge for other ECUs. The external BrickOS adapter adds the BrickOS experience to existing compatible third-party ECUs and does not control an engine independently. Each has its own navigation, documentation and downloads. Shared client software may appear in both product areas; adapter firmware is proprietary, not a public source or binary download. Public adapter descriptions focus on usage, client devices and external connections: female USB-A, female 2.5 mm RS232 serial jack, 12 V input and SMA antenna connector. Publish direct CIA client installers only when verified release assets exist. Do not advertise unreleased features.

### Purchasing

- **Big Brick**: C$799 CAD, one fully equipped build-to-order configuration with all eight onboard IGBTs and 256 MB SD logging included.

Big Brick ships with mating harness connectors and terminal pins, not a preassembled engine harness. Shipping and any applicable taxes are confirmed at ordering. Online checkout on the website is not currently active; confirm ordering availability directly.

### Accuracy rules

- Big Brick has **16 dedicated low-side outputs** and **eight onboard IGBT dumb-coil drivers** that operate in parallel with eight of the 12 smart-ignition signals without repurposing low-side outputs.
- All **12 Big Brick smart ignition outputs are 5 V logic**, separate from **four switched VBAT high-side outputs**.
- Big Brick has the integrated LSU 4.9 controller, knock sensing and non-removable 256 MB logging card.
- Big Brick potential external GDI hardware integration is **not tested or validated**.
- Mini Brick **does not support GDI** and does **not** have an internal wideband controller.
- Big Brick pin **A17 is SGND**, pin **A19 is AV8**, and **C9 / PRTL resets forgotten Wi-Fi SSID and password** (it is not the ordinary captive portal trigger).
- Connector B H-bridge outputs B1/B2/B4/B5 are annotated **6 A max** in the developer-supplied original pinout drawing; earlier 8 A transcription was incorrect.
- Engine factory coil type varies: M54 passive/dumb (DME-side driver); common GM LS smart; VW 1.8T AEB external module vs later internal igniter; early 4G63 turbo external igniter vs some later internal igniters; K20A/K24A factory coils to be confirmed for the exact part and year.
- The previous AI-generated engine wiring diagrams contained unverified assumptions and **must not be treated as installation instructions**.
- Mini Brick has a developer-provided 48-cavity connector map in this repository; it is an in-development reference that is not independently electrically or production verified. Check physical connector orientation and final PCB revision before wiring.
- Engine library entries are **research candidates, not verified compatible installations**. Never invent vehicle-side pinouts, tested calibrations, sensor requirements or fuse values.

Descriptions and ratings are supplied by the Brick ECU developer; linked rusEFI manuals explain the upstream firmware/platform concepts, not guaranteed Brick-specific implementation.

### Adding validated engine guides

Each engine page must include exact engine code and model/year, OEM connector references, verified Brick ECU pin and configuration mapping, sensor power requirements, document revision, testing evidence, and known limitations. Until all are verified, leave the existing 'not assigned' placeholders and research status in place.

### Deployment

Cloudflare Workers is connected to this GitHub repository; changes to the configured production branch should trigger a deployment. The site is static HTML/CSS/JS; linked pages must be served as files from the repository root.

## External documentation

- [rusEFI Proteus manual](https://wiki.rusefi.com/Proteus-Manual/)
- [rusEFI microRusEFI wiring](https://wiki.rusefi.com/Hardware-microRusEFI-wiring/)
- [rusEFI trigger patterns](https://wiki.rusefi.com/All-Supported-Triggers/)
- [rusEFI wiring concepts](https://wiki.rusefi.com/FAQ-Basic-Wiring-and-Connections/)

## Confirmed research notes (user-reviewed)

- **GM LS Gen IV factory 58X crank sensor:** use **5 V supply**, consistent with the MicroSquirt/MegaSquirt reference and confirmed by the project owner on 2026-11-02. An earlier third-party Haltech wiring reference cited 12 V; do not copy that into Brick ECU wiring guidance for the factory Gen IV 58X sensor. Verify sensor part number and signal pull-up requirements for every actual harness before publishing a connector-level wiring diagram.
- **Gen III 24X** uses a 12 V supplied internally conditioned digital crank sensor, generally a 1X cam and factory smart coils. **Gen IV 58X** uses a different crank pattern and 4X cam, generally smart coils. **Gen V 58X / 4X** additionally introduces GDI that is not validated on Big Brick.
- Big Brick LS candidate support is not a proven vehicle installation; publish engine-specific physical connector maps only after sensor/harness variant verification.

- **Always publish exact rusEFI / TunerStudio selections as well as hardware:** crank trigger pattern and menu label, cam/VVT wheel mode and menu label, trigger input pin assignment, Hall/VR classification and sensor supply voltage, trigger edge/polarity, trigger angle/offset, synchronization evidence, ignition-driver type, injector type, and firmware build used. Do not use physical wheel descriptions alone in a base-calibration guide.
- **GM Gen III 24X:** starting crank menu family **GM 24x** (rusEFI firmware enumerates **GM 24x 3 degree** and **GM 24x 5 degree** variants; match actual wheel/firmware rather than assuming either). Cam mode is **Half Moon** or **Single Tooth**, depending on the physical cam wheel; aftermarket conversion kits may change the correct choice. User-supplied configuration guidance, checked against rusEFI supported-trigger enumeration; not a fully verified Brick calibration.
- **GM Gen IV 58X / 4X:** starting crank mode **60-2** and cam/VVT mode **Bosch Quick Start**, per user-verified rusEFI setup. rusEFI documents both 60-2 and Bosch Quick Start menu choices; confirm actual cam waveform/4X compatibility with the installed firmware and trigger logger before publishing as a tested preset. Factory Gen IV 58X crank sensor **5 V** supply as noted above.
- **GM mixed trigger builds:** choose from the physical crank/cam hardware, not just the nominal engine generation; cam kits and timing covers can swap 1X, 2X, and 4X hardware. A 24X crank + 4X cam combination is specifically reported unsupported in Haltech's documented LS trigger combinations; no assumption that rusEFI matches this without separate verification.
- Apply the same crank-menu + cam-menu + electrical requirements + trigger-angle verification to each BMW engine variant when research is reviewed. Store unknown selections as **unverified**, never infer from BMW family or 60-2 tooth count alone.
- **Honda K20/K24 buyer caution:** community members have reportedly observed significant ignition-timing wander with rusEFI's factory 12+1 Honda K crank decoder. The reports are user-supplied and have not been independently reproduced or verified on Brick ECU. Do not assume that decoder availability demonstrates timing stability: assess logged synchronization and fixed timing against a physical reference; consider compatible higher-resolution trigger-wheel options if reliable timing is not achieved. No replacement-wheel/decoder combination has been validated on Brick ECU.

## Trigger wheel and synchronization constraints

- **Big Brick / rusEFI general wheel configuration limit: 300 teeth per crank revolution** (current TunerStudio `customTotalToothCount` upper bound is 300). Check the actual tooth/event count in the correct rotational domain, and ensure the chosen decoder supports the electrical waveform; tooth count alone does not establish compatibility.
- **GM Gen II LT1/LT4 Optispark:** the distributor is driven at cam speed and contains **360 high-resolution optical slots per distributor revolution** (equivalent to **180 slots per crankshaft revolution**) plus a separate **8-slot, varying-width low-resolution track**. Do not incorrectly classify it as >300 teeth *per crank revolution* based on the 360-slot number.
- Current rusEFI offers the exact trigger option **`GM LT1 Optispark (8-slot only)`**. This uses the low-resolution 8-slot track and *does not* read the 360-slot track. An aftermarket crank trigger wheel is **not inherently required** if the 8-slot decoding and installation are suitable, but is a reasonable separately validated option when higher-resolution triggering is desired.
- As with all engine guides, require actual sync logs and verified ignition timing stability before advertising confirmed support. References: https://github.com/rusefi/rusefi/blob/master/firmware/integration/rusefi_config.txt and https://www.msextra.com/doc/pdf/MS3XV357_Hardware-1.4.pdf .

## All-engine research expansion (November 2, 2026)

Research fields now appear for every one of 170 catalog entries, with crank geometry, cam synchronization, electrical sensor requirements, actual rusEFI decoder correlation, unresolved validation and technical source links.

Research added for: GM LS2 24X/1X, Gen V LT 58X/4X and GDI limits, GM 7X and Optispark; BMW M54/S54 double VANOS, N54 Hall 60-2 vs N55 magnetic multipole; Ford TFI, Modular 3V, Coyote Ti-VCT and Duratec; Honda OBD1 distributor 24+1 and earlier 16-tooth, K24 and J30A2; Nissan QR25/MR18 36-2-2, HR irregular crank, VK56DE 36-1-1 plus phase, VQ30 cam-only; Mazda Miata 4+2 CAS, NC MZR multi-gap, RX8 and Skyactiv limits; Mitsubishi special 36_2_1 and 6G72; Subaru uneven six-crank/seven-cam, EZ30, SVX multiple pickups; Dodge Neon, Chrysler NGC decoder warnings, Jeep Renix, Hemi, Viper; and Suzuki, Daihatsu, Rover, Renault, Skoda, Fiat, Mercedes, Kawasaki, Benelli and Arctic Cat.

**Scope:** A special multi-gap, distributor, optical or magnetic wheel must not be represented by an arbitrary generic number of missing teeth. All documented custom counts are crank-only candidates unless cam/phase also matches. Native factory GDI remains unsupported/untested on Brick hardware: Big Brick external driver integration is experimental and Mini Brick has no GDI software.

## Engine finder confidence methodology — historical v1, superseded by v2

The original 170-entry original `docs/engine-finder-data.js` catalog, expanded by 67 research records in `docs/engine-finder-expansion.js`, contains separate per-entry `confidence.big` and `confidence.mini` **non-statistical engineering screening percentages** plus `confidence.basis[]` explanations. These are not verified success probabilities, test results, installation recommendations or guaranteed engine compatibility. No engine in this list is asserted to have run on a Brick ECU.

**Rubric v1** (applied to native factory trigger and original factory fuel system):
- Trigger evidence: named rusEFI decoder +42; source-identified generic wheel candidate +30; unknown exact crank/cam configuration +14; broken or stock-unsupported = 0.
- Phase evidence: known cam/VVT mode adds up to 12; less certain information adds 3–7.
- Hardware: Big Brick up to 8 cylinders +26; 9–12 cylinders +16 and penalty for mandatory batch fuel. Mini Brick 1–4 cylinders +24; 5–6 cylinders +11 with added wasted-spark/injector-allocation penalty; >6 cylinders = 0.
- Additional caps/penalties for non-native actuator control such as BMW Valvetronic, passive ignition-coil drivers, quad-cam VVT, S54 complexities, decoder issues and unverified Honda K timing wander.
- Original factory GDI, unsupported Nissan factory 360-slot optical CAS, broken decoders, and unverified rotary fuel/ignition scheduling = 0% in the *native-stock-system assessment*. Aftermarket trigger replacements, port-injection conversions, or external GDI controller experiments are not evaluated by this score.
- The current untested screening-score cap is 79/100; confirmation would require correct OEM variant, sensor waveforms/voltage, firmware mode, sync logs, fixed-timing verification, safe coil/injector drivers, and an actual installation validation record.

**Trigger-wheel research notes:** the Ford Coyote Gen I pattern is documented as 36-1 by Haltech, while Gen III is described as 60-2 in third-party tuning documentation (the Gen IV wheel remains unverified); the rusEFI wiki explicitly does not support Nissan's factory high-resolution optical CAS; 4B11 and 4G69 are listed examples of 36-2-1. Exact engine variants and all wiring are still unvalidated. Selected individual entries include technical-source links.

Source references: [latest rusEFI trigger menu](https://github.com/rusefi/rusefi/blob/master/firmware/integration/rusefi_config.txt), [supported trigger wiki](https://wiki.rusefi.com/All-Supported-Triggers/), [rusEFI wiring and injection limits](https://wiki.rusefi.com/FAQ-Basic-Wiring-and-Connections/), [Ford Coyote trigger reference](https://support.haltech.com/portal/en/kb/articles/coyote-engine).


## Engine-by-engine trigger-wheel research and evidence levels

- The engine finder stores research fields per engine variant (OEM evidence and decoder evidence vary): `crankWheel`, `camWheel`, `electrical`, `decoderCorrelation`, `remaining`, `notes`, `status`, `checked` and `sources`.
- Where proven physical wheels match rusEFI's general missing-tooth shape, `research.genericWheel` records the TunerStudio generic-wheel option plus nominal tooth count and missing tooth count. A numerical match does **not** prove that cam phase or synchronization works.
- **Original research audit completed for 170/170 records; 46 regular missing-tooth crank candidates.** Evidence: 55 trigger wheel sourced, 55 family-wheel sourced, 3 OEM wheel sourced (rusEFI pair unresolved), 19 partial, 20 hardware constraints, 2 unresolved cam/crank generic pairings, and **16 decoder-only entries** lacking independently verified OEM wheel details for a particular year/variant. No record is a tested Brick ECU installation. Never infer generic wheel counts from unsupported shapes.
- Variants split after audit: early/VVT-i 1UZ and 2UZ, crank-sensor versus distributor 2JZ-GE, and Mitsubishi 4G63 Evo 4–8 versus Evo 9; those have substantially different engine-position patterns.
- Source-checked examples: [Toyota UZ](https://support.haltech.com/portal/en/kb/articles/1uz-fe-engine), [Honda F20C](https://support.haltech.com/portal/en/kb/articles/f20c-ap1-engine), [Ford Barra](https://support.haltech.com/portal/en/kb/articles/4-0l-barra-engine), [Mazda LF-VE NC](https://support.haltech.com/portal/en/kb/articles/mazda-lf-mzr-engine), [Mitsubishi 4G63](https://support.haltech.com/portal/en/kb/articles/4g63-trigger), [rusEFI current firmware](https://github.com/rusefi/rusefi/blob/master/firmware/integration/rusefi_config.txt).
- Crucial limitation: Big/Mini each expose two native VR channels. A VR crank plus both VR cams (Barra and some Toyota UZ VVT-i arrangements) requires third-channel signal conditioning; the candidate scores reflect that need.
- **Open issue:** Haltech documents 12 V power to typical Gen IV LS 58X sensors, while MS3 guides document 5 V power to gray 58X sensors. We do not resolve this by assumption; always verify the actual sensor part number and intended supply.

## Software downloads and licensing
- Downloads page: `/docs/downloads.html`. The current installer for TunerStudio MS Lite (free) and registered TunerStudio MS (licensed) comes from EFI Analytics: https://www.tunerstudio.com/index.php/downloads .
- Registration: https://www.efianalytics.com/register/register.jsp?appName=TunerStudioMS . A one-time optional paid TunerStudio MS license activates VE Analyze Live (AutoTune), high-speed logging (over the approximately 15 Hz Lite limit, hardware permitting), tabbed customized gauge dashboards, and advanced analysis. This license is purchased from EFI Analytics, not Brick ECU; **MS Ultra** is a separate optional tier. Prices/activation terms are set by the vendor.
- Big Brick upstream board target: Proteus F7, `https://rusefi.com/build_server/rusefi_bundle_proteus_f7.zip`.
- Mini Brick upstream board target: microRusEFI F4, STM32F407, `https://rusefi.com/build_server/rusefi_bundle_mre_f4.zip`.
- Both ZIPs are **generic rusEFI builds**, not Brick ECU-validated firmware releases. Generic packages may change board mappings, wireless support, or tune compatibility; back up settings and verify exact hardware/firmware targets before any use. Big/Mini are not interchangeable.
- Fast TunerStudio laptop logging is a licensed application capability and is conditional on the ECU and physical/network connection. Big Brick's onboard 256 MB logging is a distinct function.
- Source of current firmware links: https://rusefi.com/build_server/ ; registered MS feature list: https://www.tunerstudio.com/index.php/products/tuner-studio/tunerstudioms .

## Navigation and discoverability

The homepage now exposes Engine Finder, Big Brick pinouts, Downloads and Documentation as four visible navigation shortcuts; main navigation links Engine Finder and Downloads separately. Documentation indexes all eight resources under `Tools`, `Downloads`, `Hardware` and `Guides`. Downloads is its own category, not a guide. Mini and Big Brick product pages also link directly to relevant product resources. Keyword search remains optional, not required to discover sections.

### Honda distributor, BMW M54 and early EJ Subaru wheel cross-check (2026-11-02)

- Honda D/B/H OEM distributor variants: 24 CKP teeth on a CAM-speed distributor produce 12 events per crank revolution. rusEFI's Honda OBD1 profile explicitly uses `TT_12_TOOTH_CRANK` with `VVT_SINGLE_TOOTH` for CYP; this is not equivalent to arbitrary generic 12/0 tooth settings. Early 16-tooth distributors and some late H22A oil-pump mounted CKF variations require separate identification. Sources: https://github.com/rusefi/rusefi/blob/master/firmware/config/engines/honda_obd1.cpp ; https://rusefi.com/forum/viewtopic.php?t=2013 ; https://support.haltech.com/portal/en/kb/articles/b-series .
- BMW M54: official M54 MS43 training documents Hall-effect crank and two Hall-effect cam sensors; 60-2 crank reference is supported by aftermarket M54 engine data. Cam impulse-wheel phase shapes and full double VANOS remain untested with Brick. Sources: https://bmwtuning.co/wp-content/uploads/2023/08/BMW-M54-Training-Doc.pdf ; https://www.vems.hu/wiki/index.php?page=MembersPage%2FJosephBmw .
- Subaru early 6/7: **six crank teeth and seven cam teeth**, both VR for specifically documented EJ20G/EJ20K. Use the named `SUBARU_7_6` decoder, NOT a generic even 6/0. EJ22/EJ25 entries remain variant-dependent until OEM year/sensor evidence is available. Sources: https://support.haltech.com/portal/en/kb/articles/ej20-engine ; https://wiki.rusefi.com/All-Supported-Triggers/ .


## 2026-11-02 engine-library research extension

- **67 new engine research candidates** added in `docs/engine-finder-expansion.js` across VW/Audi VR6/2.7T/EA113/EA888, Toyota 4AG/3S/GR/AR, Volvo Redblock/Whiteblock, BMW M20/M42/M44/S50/S52/M60/M62, GM 3800/Ecotec, Honda J/L/R, Mercedes M-series, Ford Zetec/Lima/ST, Nissan KA/CA/RB, Mazda rotary and Subaru EJ207/FA/FA24. **237 total records**.
- The expansion is loaded after the original 170 and before `engine-finder.js`; it adds practical integration questions and explicit external-source annotations to *all* entries. Sensor, coil, injector, actuator, vehicle harness and validation sections appear per engine.
- Reference URLs, even when well-identified, have **not all been independently checked for accessibility or applicability**; verify each exact model/year from OEM service literature before publishing electrical specs. Family-level evidence and competitor ECU pinouts are not engine harness verification.
- All per-engine entries remain research candidates, **not verified engine compatibility**, with developer-reported VQ35DE and Gen IV LS Big Brick running results, but without published vehicle-side pin maps or complete setup logs. Default unknowns intentionally remain unassigned. New source conflicts are tracked separately and shown in the finder.
- Special engineering cautions: 4A-G and 3S generation-specific trigger variations; VR6 and EA888 engine-code variations; factory GDI outside validated software; Nissan factory optical CAS not natively validated; rotary synchronization and trailing ignition not Brick-validated; third VR sensor conditioning for certain VVT engines.
- **Research not finished:** most catalog entries still need donor-specific OEM diagrams, measured trigger data and published running records before they can be called finished. The legacy 16 decoder-only entries remain unresolved.


## November 2026 catalog expansion and status

- An additional **67 researched candidate variants** across 11 existing/new manufacturer groups have been added, bringing the searchable catalog from **170 to 237 records** and **23 manufacturers** (Volvo is new).
- `docs/engine-finder-expansion.js` applies a supplemental source/electrical audit to every original and new record; the engine finder now displays sensor requirements, ignition-stage cautions, injector considerations, auxiliary controls, vehicle-harness validation gaps, conflicting references and source links.
- New families include VW/Audi VR6, R32, 2.7T, EA113/EA888; Toyota 4A-G, 3S, GR, AR, AZ, NZ; Volvo redblock/whiteblock; BMW M20/M42/M44, S50/S52, M60/M62; GM 3800/Ecotec; Honda J/L/R; Mercedes M104/M111/M112/M113; Ford Zetec/Lima/ST; Nissan KA/CA/RB; Mazda RX-7; Subaru EJ207/FA20/FA24.
- **Evidence limit:** 237 catalog entries are *research records*, not 237 verified Brick ECU configurations. Source lists include independent third-party references and firmware documentation; a URL does not establish a specific engine/year pinout, and linked material may apply only to adjacent versions. Detailed wiring and sensors remain unresolved where source specificity is insufficient. The original 16 decoder-only entries remain unresolved.
- **Do not publish unverified pin numbers, supply voltages, trigger edges, ignition dwell or ECU mappings as confirmed facts.** Existing known conflicts remain explicitly visible. Factory GDI and rotary management are unvalidated.


## Engine research completion inventory

**Latest documented engine-control research (November 8, 2026): 33/237 records have all seven research fields addressed; 204 remain incomplete.** This is research documentation, not validated installations. See [new sourced addendum](docs/ENGINE_RESEARCH_ADDENDUM_20261108.md) and [live research status](docs/research-status.html). Automated checks in `scripts/research-audit.mjs` verify these figures and the source additions on each commit.


- [Full 237-engine finished/unfinished research ledger](docs/ENGINE_RESEARCH_AUDIT.md) — all records grouped by evidence status, with remaining verification, technical reference links and uncited-engine gaps.
- [Searchable on-site research status](docs/research-status.html) — filter by manufacturer, evidence stage, engine code and completion. All current entries are research-only; none is validated as fully finished.

## Engine confidence v2: seven independent evidence layers (November 3, 2026)

The live engine finder uses `docs/engine-confidence-v2.js` to calculate **independent Big Brick and Mini Brick** scores in seven engineering categories: crank trigger (25%), injector channel count (15%), ignition signal count (14%), coil/igniter electrical type (14%), cam/VVT wheel and VR input capability (14%), factory MAP/MAF load strategy (8%), and port versus direct injection (10%). **See [the complete v2 scoring method](docs/ENGINE_CONFIDENCE_METHODOLOGY.md).**

Smart coils are preferred; a compatible external igniter or an ignited single-coil distributor may be workable, but check distributor base timing and rotor phasing. Big Brick's six native IGBT power stages **share** the 16 low-side channels. Mini Brick ignition output power-stage capability is not assumed, so dumb factory coils score extremely poorly without an independently verified external igniter. Native factory GDI is unvalidated, and third VR pickups exceed the two native VR conditioners without extra hardware.

The model distinguishes factory manifold MAP from MAF and from boost-only sensors. rusEFI speed-density is preferred when MAP is suitable, while MAF/Alpha-N may still work. **Unknown OEM equipment remains unknown.** No score is a success probability or a verified wiring/calibration endorsement; total confidence is capped at 79 before testing and set to zero for known native stock-system blockers. All 237 entries have the seven layers, but some layers still have unverified coil, airflow and VVT specifics, so this is **not a completed engine-by-engine approval audit**.

## Field-by-field engine research audit (2026-11-03)

- [All 237 engines: ignition, MAP/MAF, injectors, VVT, scores, unknowns, source links](docs/ENGINE_SUBSYSTEM_GAPS.md) — auditable source-coverage ledger with independent Big/Mini screening scores.
- Latest source-classified fields in this pass: **109** engine entries with specific coil-power-stage types, **102** with factory MAP/MAF identification, **71** with port-injector counts, and **6** with source-specific injector electrical impedance classes. All remaining values explicitly stay unknown or revision-dependent.
- Critical newly established hardware issue: 1997 Supra 2JZ-GTE low-Z injectors and original resistor pack; DSM turbo 4G63 low-Z/resistor pack; Suzuki G13B 2.2-ohm injectors with unknown OEM/current-limiting interoperability. None of these constitute Brick low-Z injector driver approval.
- The [live searchable research-status table](docs/research-status.html) can now filter by missing trigger, injector count/current, coil count/driver, cam/VVT, load sensing and actual Brick installation evidence. The developer has reported successful Big Brick operation on VQ35DE and a Gen IV LS; complete per-variant validation documents are still unavailable.

- A documented source conflict in VW 1.8T: the general Haltech family guide describes an external four-channel igniter, while VW factory ATW/AUG/AWM service references identify integrated four-pin coil output stages. The engine finder now distinguishes AEB versus those later engine codes and exposes both sources rather than claiming one architecture for all 1.8T builds.

## Site presentation and copy pass (2026-11-03)

- A playful blue-green field-console style now applies to **all public HTML pages** via `field-console.css`, with rounded scanner panels, pale green accents, reduced borders and shadows, soft botanical motifs and calmer typography. The design uses original CSS; no Nintendo graphics, logos or game assets are included.
- Hero/product copy, documentation navigation descriptions and download explanations have been tightened. The engine finder keeps critical compatibility warnings visible, while long OEM wheel research, electrical notes, conflicts and source libraries are collapsed into accessible expandable sections.
- Do not change technical claims while rewriting marketing copy. The GDI limitation, Big's **16 total** low-side outputs with six included IGBT stages, and Mini's unverified Brick-specific terminal map remain explicit.

## Website integrity

`.github/workflows/site-integrity.yml` checks all public HTML pages for broken local resources, anchors, mobile viewport declarations and Mini Brick checkout links. It also checks JavaScript syntax and verifies that all 237 engine records retain the seven-field research audit. These automated source checks do **not** replace live Cloudflare deployment checks, iPhone browser testing, account-side Payhip listing controls or Cloudflare deployment status.

## Real-world engine evidence

**Big Brick developer-reported running results (2026-11-03):** Nissan **VQ35DE** and a **GM Gen IV LS** engine both ran successfully. The specific Gen IV LS engine code was not supplied, so this is a family-level report rather than individual confirmation of LS2, LS3, LS7, L92 or L96. These are direct developer reports, not independent certification, and no exact harness map or tune has been published.

The site also links documented [rusEFI community running projects](docs/RUSEFI_RUNNING_EXAMPLES.md) and the [official community running-engine archive](https://wiki.rusefi.com/List-of-Engines-Running-rusEFI/). Community success is evidence of rusEFI firmware operation on the **reported hardware**, not proof that the identical engine-year setup was tested on Brick. **High-impedance (>8 Ω) port injectors work natively with saturated rusEFI injector drivers**, without an external peak-and-hold controller; only original low-impedance injectors require an appropriate current-limiting arrangement. [rusEFI injector reference](https://wiki.rusefi.com/Injectors/).

## Website help

Brick ECU now uses direct navigation to its installation guide, 121-pin pinout, technical specifications and software documentation. The experimental Ask Brick AI widget and searchable auto-answer page have been removed from the public website. The optional backend was retired in source and returns HTTP 410 after redeployment; any independently deployed Cloudflare Worker must also be disabled in the Cloudflare dashboard to guarantee shutdown.


### Product preorder launch
BrickOS is the primary storefront product at C$120 CAD; Big Brick ECU is also a preorder at C$799 CAD. Official release for both is January 1, 2027; preorders may ship earlier. Email-only support, no telephone or on-call support. Activate each checkout only once its actual physical-product payment URL and seller terms are configured. The pages explicitly state payment is pending. Product photos will be provided later; do not fabricate photos. Verify applicable shipping, taxes, accessories, dispatch date, cancellation/refund and warranty terms before collecting money.

## Private order management

Owner-only Cloudflare Access at https://orders.brickecu.com/. The Worker verifies the signed application JWT and configured owner email for every private route. The test desk reads paid Stripe Checkout Sessions directly on refresh (even if webhook delivery is delayed), shows webhook receipt status, stores fulfillment and tracking in Stripe metadata, and prints test packing slips. Totals cover retrieved pages only. It does not purchase postage, send email, accept live payments, or automatically notify customers. Packing/shipping updates require a fresh Stripe PaymentIntent and charge check; partial refunds, disputes and unverified charges block these updates. Grant the restricted test key PaymentIntents and Charges read access for this check.

Launch gate: verify test checkout and test webhook delivery; confirm tax treatment, customer terms, actual shipping rates and carrier; configure separate restricted live credentials and signed live webhook; implement and verify live checkout and refund/dispute handling; confirm deployment and perform a controlled end-to-end live payment/refund before enabling public purchases. Never put secret values in GitHub. Test credentials must remain separate. Stripe Dashboard webhook endpoint for test: https://brickecu.com/api/checkout-test/webhook, checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed. Add STRIPE_TEST_WEBHOOK_SECRET to brickbase production runtime as an encrypted secret.

### Live checkout staging (disabled by default)

The independent live API is /api/checkout-live/ and its checkout page is /checkout-live.html; do not link from product pages until launch is approved and verified. Private live operations and preflight are at https://orders.brickecu.com/live. Live and test sessions, credentials, signed webhooks and order records are isolated. Before launch configure STRIPE_LIVE_KEY (restricted live; Checkout Sessions, Shipping Rates, Products, Prices write; PaymentIntents and Charges read), STRIPE_LIVE_WEBHOOK_SECRET, LIVE_ALLOWED_COUNTRIES (explicit comma-separated ISO country codes within quoted destinations), LIVE_TAX_MODE (stripe_tax or no_collection_confirmed only after verifying tax obligations), LIVE_TERMS_APPROVED=true (publish approved terms in Stripe public business details and verify Checkout consent), LIVE_WEBHOOK_VERIFIED=true after validating webhook setup, LIVE_RATE_LIMIT_READY=true after configuring and testing edge rate limiting, then LIVE_CHECKOUT_ENABLED=true only when ready to sell. Keep the enable flag false during setup. Live webhook: https://brickecu.com/api/checkout-live/webhook with the same three Checkout events as test. Configure receipt emails in Stripe; carrier labels and shipment emails remain manual. The API supports one product/unit per checkout. Test actual Stripe tax, consent, fulfillment, refunds and permissions before opening public purchases.

Owner-approved policy: brickecu@gmail.com for customer support and cancellations; full refund before dispatch; ship to eligible Canada Post destinations at verified Canada Post estimated postage. The four fixed regional rates remain test fixtures, not carrier quotes. LIVE_SHIPPING_RATES_VERIFIED must stay unset until actual rate verification/replacement is complete. Current live configuration remains disabled; manual quote requests are available on product pages without creating an order or accepting payment. Origin postal code, packed weights and dimensions, carrier availability, seller disclosures and tax eligibility are still required. The live country list currently supports only the original region set; expand it using verified carrier/service eligibility before promising automated worldwide checkout.

Live shipping configuration: LIVE_SHIPPING_RATES_JSON is an explicit country-to-product CAD-cent map (keys `brickos` and `bigbrick` for each approved ISO country); only countries also listed in LIVE_ALLOWED_COUNTRIES are offered. No live rates inherit the test fixtures. Set rates only after actual packed dimensions, weight, destination and tracked service estimates are verified. Country-level prices are estimates, not live postal-code quotes; retain individual quotes for destinations with varying costs. Private order details link directly to Canada Post rate and prepaid-label tools. Drop-off planned for Summerland, BC; provisional rating postal code V0H 1Z0, not sender/return address.

### Gmail shipping notifications

Shipping notification is sent on saving a shipped order, using the email stored by Stripe. Test orders have [TEST] in the subject and explicitly say no parcel shipped. Live payments remain independently disabled until launch. The owner can request a notification for an already-shipped order; a SQLite Durable Object per Stripe session prevents repeat sends, including concurrent requests. Uncertain Gmail outcomes are not automatically retried; check Sent mail. Known Google authorization/rejection failures can be retried. Gmail API accepts messages but does not guarantee inbox delivery. Configure the send-only scope `https://www.googleapis.com/auth/gmail.send` and the three encrypted secrets GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN. External testing OAuth tokens expire after seven days; renew with production authorization before launch. Paid order confirmations now use the verified Stripe webhook, the checkout recipient and CAD payment totals. The same Durable Object keeps separate durable claims for order confirmation and shipping. The private order desk can send missing confirmations for already-paid orders after a fresh payment review. Known retryable notification failures return a retryable webhook status; uncertain outcomes must be reviewed manually. Cancellation emails are not yet implemented.

The private order desk root is now live operations; `/test` is the isolated sandbox. The owner-only email connection check refreshes OAuth without sending mail, and displays allowlisted Google error codes without credentials or raw provider messages. Order details show stored email outcomes; ambiguous sends remain blocked from automatic repeats. Live checkout remains disabled by default.

Saving an order as Packed now sends a separate packing notification; saving as Shipped sends carrier and tracking. Both use independent durable claims and the recorded checkout email. Saving Awaiting packing does not send an email. The private desk refreshes all three notification states after fulfillment saves.

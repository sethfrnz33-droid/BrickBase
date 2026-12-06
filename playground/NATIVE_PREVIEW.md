# Actual 3DS native browser preview

The compatibility lab no longer uses an HTML approximation of the handheld. A real offline-only Brick Tuner Suite .3dsx is built from the selected BrickOS branch and executed by the GPL Azahar WebAssembly port, pinned at `6b6285edbf145073247a43fd7cbe7ad1497e483f`. The emulator uses native framebuffer rendering and its existing controls. A visitor's INI is copied into an ephemeral virtual SD card, never uploaded. Replay bytes are explicitly synthetic or supplied matching capture bytes; native parser limitations still apply.

The private BrickOS workflow produces a public-ready `native` directory as a build artifact. Publish only that directory to `playground/native/` after smoke testing; the native application source stays in BrickOS. The lab enables launch only when a manifest is deployed. No fake UI is shown if the executable is missing.

For updates, run the native preview workflow on the active INI development branch, run `node scripts/sync-playground.mjs ../BrickOS` on the same revision, and publish the new native artifact. The upstream emulator build and patch scripts are pinned and fail if expected interfaces change. The emulator's GPL corresponding source is linked in SOURCE.txt; the native .3dsx is a separate guest application.

## Verified website publication
Run the `Publish verified native 3DS preview` workflow in BrickBase with the successful BrickOS build run ID. Its only cross-repository credential is the repository secret `BRICKOS_ARTIFACT_READ_TOKEN` (fine-grained token restricted to BrickOS, Actions read-only). The website workflow verifies the artifact, boots the native executable in Chromium, checks the framebuffer and exercises controls, and commits only the verified public assets. It never copies private source or changes the checkout settings. If the secret or boot check is missing, publication fails closed.

## Local ECU simulation
The website-only guest adapter uses parsed native INI metadata to serve ephemeral calibration pages, table axes and live samples. Matching capture page bytes may replace synthetic pages; synthetic data is not an actual tune. Physical transport and ECU commands remain disabled. Local edits do not affect any ECU, and restarting discards them. The device build is not modified.

MSQ files are parsed in the browser (no upload), require an exact matching signature, and are mapped to bounded simulator pages using INI field types, offsets, array dimensions, byte order, scaling and bit labels. Import results report unresolved/missing fields; non-imported values are not verified tune values. R70 native and TS replay conversion conventions differ, so their encodings are kept separate. No live ECU commands are introduced.

The native preview offers 2× internal rendering on WebGL and an optional 1× mode. Display canvases retain the actual source resolution instead of downsampling. The engine panel sends a synthetic ten-float mailbox to the local virtual SD card; the website-only guest reads it and injects encoded values through its original telemetry decoder. RPM, MAP, TPS, AFR, lambda, coolant, intake temperature, voltage and load are adjustable; supported channel names and codecs depend on the selected INI. L+R can be held together with the dedicated shoulder button or E key.

## Development snapshot distinction

The December 3, 2026 R87 3DS and v58 DSi source snapshots are not the published native guest. The existing guest manifest identifies source commit 222e02e4dc43d98672fa02a35d72e4a41d71316b. The DSi browser emulator and public physical-console packages are not yet published. The customer-facing [complete manual](/docs/brick-tuner-suite.html) describes the current controls, simulator, features and limitations. Do not change the manifest to identify a newer release without rebuilding and testing the actual offline guest.

## DSi native test station

The DSi station uses a separate pinned melonDS browser runtime. It is an offline native-executable boot test, not the 3DS guest's ECU simulator. The uploaded physical-console NDS may need DLDI/SD assets and DSi firmware, and may not boot in DS mode; do not advertise a working DSi simulation before the native offline guest and ECU adapter have been tested. Physical-console 3DSX releases must not overwrite the offline-only 3DS guest.

The DSi station now shares the main Playground viewport. The original DSi URL redirects to `?station=dsi`. Its shell uses two native 256×192 canvases, physical button positioning, touchscreen coordinates and the same keyboard conventions as 3DS. The pinned NDS is automatically fetched and SHA-256 checked; a missing or incorrect file stops boot rather than showing a ROM picker. The exact developer NDS still needs publication to `downloads/handhelds/`. The current ROM is a physical-console build, not a verified offline ECU simulation guest.

## December 6, 2026 synchronization

The browser preview incorporates R87 browser-source changes while retaining the public shared-engine hooks and isolated transport. The 3DS guest remains R61 (independent manifest). The published DSi NDS remains the boot-tested binary; its source revision is not inferred from later source packages. New native guests require compiled offline builds and boot tests before publication.

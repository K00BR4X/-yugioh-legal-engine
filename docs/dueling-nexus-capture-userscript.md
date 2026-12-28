# Dueling Nexus automatic capture userscript

`prototype/dueling-nexus-capture.user.js` is an experimental Tampermonkey userscript that starts on Dueling Nexus pages and captures only information rendered in the user's browser.

## Install once

1. Install Tampermonkey in the browser.
2. Open the userscript file from this repository: [dueling-nexus-capture.user.js](https://github.com/K00BR4X/-yugioh-legal-engine/blob/main/prototype/dueling-nexus-capture.user.js).
3. Open the file's **Raw** view and install it in Tampermonkey. If GitHub offers only source text, create a new Tampermonkey script and paste the file contents once.
4. Reload Dueling Nexus. A small **YGO Capture** panel should appear in the lower-right corner.

The script runs automatically on matching Dueling Nexus pages. It does not require pasting code into DevTools for each duel.

## What it captures

- Current rendered field slots and visible card passcodes from image URLs.
- Occupied-but-unidentified slots (for example, sleeves/facedown cards) without guessing their identities.
- Player/opponent hand counts and only the passcodes actually visible in the DOM.
- Debounced changes between consecutive board snapshots.
- Text from candidate visible Game Log / Event Log containers when their IDs/classes match the discovery selectors in the script.
- Diagnostics identifying which candidate log containers were found.

Use **Exportar partida** to download a JSON file. The data is stored locally in this browser's localStorage until exported or cleared by the user. It is not uploaded to a server.

## Important limitations

- The current Dueling Nexus 3.0 log container selector has not yet been verified. The userscript tries historical IDs and broad ID/class matches, then records the detected containers in `diagnostics`. A successful board capture does not imply that Game Log/Event Log capture is working.
- If the log panel virtualizes, truncates, or rewrites its text, the script records a diagnostic and preserves the newly observed text with a possible-duplicate marker. It does not pretend that the resulting sequence is complete.
- This is a passive DOM observer, not a game-client hook. It cannot see hidden opponent cards, private server state, or events absent from the rendered UI.
- The script does not reconstruct rules, chain resolution, card effects, battle positions, or legal actions.
- The exported JSON must be inspected against a real duel before treating it as a complete event stream.

## First validation

Run one short test duel, click **Exportar partida**, and inspect:
- `transitions`: should contain only actual observed field/hand changes.
- `logLines`: should contain visible log lines, if a supported log container was detected.
- `diagnostics.detectedLogContainers`: identifies the exact log containers discovered in the current client.
- `diagnostics.log_panel_reset_or_rewrite`: indicates a panel replacement/truncation that needs special handling.

Do not use this prototype to automate gameplay or send actions to the game. It only records the public UI state for later analysis.
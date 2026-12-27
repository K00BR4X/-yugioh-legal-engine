# Event Log parser prototype

This directory contains the first executable parsing slice and a full regression fixture for the real Dueling Nexus **Event Log** sample documented in [Case study 001](../docs/case-study-001-dueling-nexus-event-log.md). The first run's measurements are in the [parser results report](../docs/case-study-001-parser-results.md).

## Run tests

Requires Node.js 18 or newer. From the repository root:

```bash
node --test prototype/event-log-parser.test.mjs
```

## Deliberate limitations

- Parses observable text markers only; it does not simulate card effects.
- Does not infer hidden card identities.
- Does not equate repeated visible chain numbers with one chain or assign them global identity.
- Preserves unrecognized lines instead of dropping them.
- Does not reconstruct a complete Game State or certify legality.

The conservative observation reducer is in `event-state-reducer.mjs`; its focused and full-case tests are in `event-state-reducer.test.mjs`. It records explicit turn/phase, attacks, LP loss, named-card observations, anonymous observations, and candidate zone movements. It deliberately does not merge chain summaries or infer complete zones. Run both suites with `node --test prototype/*.test.mjs`. A legal-action generator must wait for a rules-backed state model.

# YGO live feed (Cloudflare Worker + D1)

This relay lets the Tampermonkey capture script send rendered board snapshots, individual Event Log entries and DOM transitions to a private-by-capability URL. The assistant can read the latest JSON feed when the user asks for analysis; it cannot continuously watch the browser or initiate unsolicited turn notifications.

## Security model

- Each duel channel is a cryptographically random 192-bit token in the URL path.
- The token is the read/write capability. Anyone who obtains the URL can read and write that channel, so do not post it publicly.
- The Worker stores only the data sent by YGO Capture. It does not inspect hidden game state or upload card identities that are not visible in the rendered DOM.
- Use a separate channel for each duel. Delete the channel's rows when no longer needed.
- HTTPS is required. No account API token is embedded in the userscript.

## Deploy once

1. Create a Cloudflare D1 database named `ygo-duel-feed`.
2. Execute `cloudflare/duel-feed-schema.sql` in that database's Console.
3. Create a Worker named `ygo-duel-feed`, paste `cloudflare/duel-feed-worker.mjs` into its editor and deploy.
4. Add a D1 database binding named `DB` that points to `ygo-duel-feed`, then deploy again.
5. Open `https://YOUR-WORKER.workers.dev/health`; it should return `{"ok":true,"service":"ygo-live-feed","schema":1}`.
6. In the Tampermonkey panel, choose **Conectar feed** and paste the Worker base URL. YGO Capture creates a random channel and shows the read URL. Send that read URL to the assistant once in this conversation.

The Free plan currently includes 100,000 Worker requests/day; D1 Free includes 100,000 row writes/day and 5 million row reads/day. See current official limits linked below. A normal duel should be far below these limits.

## Read format

`GET /v1/read/{channel}` returns:
- latest rendered board/hand snapshot;
- observed Event Log entries, ordered by their capture sequence;
- recent physical DOM transitions;
- manually recorded facts (for example, Normal Summon spent);
- truncation diagnostics.

`POST /v1/push/{channel}` is used by the userscript. The Worker de-duplicates retried events by (channel, sequence), so a temporary network failure can be retried without duplicating entries.

## Important gameplay boundary

This is a transport bridge, not a rules engine. Event Log lines such as "was Summoned from the Hand" do not identify Normal vs Special Summon by themselves. Use the panel's **NS gastada** control when the Normal Summon is used; the mark is saved with the current observed turn and included in the feed. Effects, chain resolution, once-per-turn use and card restrictions remain unknown unless supported by explicit evidence or manually marked.

Official docs:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- D1 pricing/limits: https://developers.cloudflare.com/d1/platform/pricing/
- Tampermonkey cross-origin requests: https://www.tampermonkey.net/documentation.php?q=GM_xmlhttpRequest

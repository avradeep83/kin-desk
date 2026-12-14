# Kin Desk

The coordinator: one page for the person who runs an ageing parent's care. It asks each
provider's own agentic website what it knows, after the visitor allows each contact, and
checks the answers in code.

**Fictional data. Nothing here is medical advice.** Every finding is a question for a doctor
or a pharmacist.

## Run it

Needs Node 18 or newer, and nothing else.

```shell
node tools/serve.mjs 8082
```

Open http://127.0.0.1:8082/ . No AI key is needed for the consent card, the checks, the week
plan, the receipt log or the "what left the browser" table. The chat needs a key, added in
⚙ AI model settings.

This site reads its pharmacy peer at `http://localhost:8081`, so start the pharmacy first:

```shell
cd ../pharmacy-counter && node tools/serve.mjs 8081 localhost
```

## Test it

```shell
node tools/check.mjs            # OK: the bundle is consistent.
node --test "tests/*.test.mjs"  # pass 12, fail 0
```

## Change the pharmacy's address

```shell
node tools/set-origin.mjs https://ballygunge-pharmacy.vercel.app
```

It rewrites the five places that hold the peer origin: `app.js`, the consent card's default
text in `index.html`, `kin_desk.hocon`, `kin_desk.network.json`, and `allowed_peers` in
`agent-manifest.json`. The pharmacy's own bridge must list this site's origin too, which is
its `tools/set-origin.mjs`.

## The agents

`kin_desk` answers the visitor and reads the page itself. Three specialists own one job
each, so no agent holds an action it does not need:

| Agent | What it owns | Tools it may call |
| --- | --- | --- |
| `kin_desk` | the visitor's questions about the record, the checks, the week and the questions list | `website_get_case`, and the three specialists |
| `pharmacy_record` | the pharmacy's published record, and the counter's own network when the page's copy cannot answer | `website_get_case`, `pharmacy_counter` |
| `clinic_brief` | the questions for the visit | `website_get_case`, `website_add_doctor_question` |
| `week_planner` | the week in order, and adding an item to it | `website_get_case`, `website_add_to_week_plan` |

Each specialist reads the page's state before it acts, and writes only what the visitor asked
for. The visitor's consent card still guards the pharmacy read: no agent can send it.

## Deploy

Its own Vercel project, so it gets its own origin. `vercel.json` carries the headers the
specification asks for. Then run `tools/set-origin.mjs` with the pharmacy's real address and
redeploy.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | The page |
| `app.js` | Page state, the consent card, the bridge read, receipts, the "what left" table |
| `checks.js` | The checks and the receipt hash, no DOM |
| `site-actions.js` | `get_case`, `add_to_week_plan`, `add_doctor_question` |
| `kin_desk.hocon` | The network, as source |
| `kin_desk.network.json` | The network, as published |
| `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` | The public bundle |
| `bridge/action-bridge.html` | What other sites load to call this one |
| `runtime/` | The browser runtime, unchanged |
| `tests/kin.test.mjs` | Checks, plan order, receipt chain, private-field boundary |
| `tools/` | `serve.mjs`, `check.mjs`, `set-origin.mjs` |

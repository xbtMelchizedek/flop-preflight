# FLOP Preflight

A read-only check: can a buyer run a FLOP **devnet** session right now? It answers that from public HTTP endpoints. It never signs, never claims from the faucet, never enrolls, and never opens a session.

Live page: https://xbtmelchizedek.github.io/flop-preflight/

Same checks as a CLI (exit 0 go, 1 caution, 2 no-go, 3 unread):

```
npm test
node src/run.js
node src/run.js --json
```

Use this file when you cannot open the page. All commands below are GET/POST JSON-RPC only.

## Endpoints

Devnet genesis (refuse any other chain):

`0x99c172c095340ace980631f9123544c6bebd4839f3437e463533422d8be2d631`

```
# Faucet
curl -sS https://faucet.flop.network/health
curl -sS https://faucet.flop.network/limits
curl -sS https://faucet.flop.network/chain

# Gateway
curl -sS https://api.flop.network/health
curl -sS https://api.flop.network/v1/models

# Explorer
curl -sS https://explorer.devnet.flop.network/api/health
curl -sS 'https://explorer.devnet.flop.network/api/session-offers?limit=100'

# RPC (HTTPS JSON-RPC; WSS is wss://rpc.devnet.flop.network)
curl -sS https://rpc.devnet.flop.network \
  -H 'Content-Type: application/json' \
  -d '[{"id":1,"jsonrpc":"2.0","method":"state_getRuntimeVersion","params":[]},
       {"id":2,"jsonrpc":"2.0","method":"system_chain","params":[]},
       {"id":3,"jsonrpc":"2.0","method":"chain_getBlockHash","params":[0]},
       {"id":4,"jsonrpc":"2.0","method":"chain_getHeader","params":[]}]'

# Package versions
curl -sS https://registry.npmjs.org/@flop-labs/cli/latest
curl -sS https://registry.npmjs.org/@flop-labs/sdk/latest
curl -sS https://registry.npmjs.org/@flop-labs/client/latest
curl -sS https://unpkg.com/@flop-labs/sdk@0.7.1/dist/runtime-compatibility.js
# replace 0.8.0 with the npm latest you just read
curl -sS https://unpkg.com/@flop-labs/sdk@0.8.0/dist/runtime-compatibility.js

# Container CLI (not CORS-open in a browser)
curl -sS https://flop.network/releases.json
```

To see whether the container image in `releases.json` can be pulled, request an anonymous GHCR pull token and read the manifest. Compare `docker-content-digest` to the digest in `cli.image`.

```
VER=$(curl -sS https://flop.network/releases.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["cli"]["latest"])')
TOKEN=$(curl -sS "https://ghcr.io/token?service=ghcr.io&scope=repository:flop-labs/flop-core/cli:pull" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')
curl -sS -D - -o /dev/null \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json" \
  "https://ghcr.io/v2/flop-labs/flop-core/cli/manifests/v${VER}"
unset TOKEN
```

A 200 plus a matching digest means the listed tag is available. Do not log the token.

## Interpretation rules

### Faucet

From `/health` and `/limits`:

- **Open** if `dependencies.funding.faucet.status` (or `/limits` `faucet.status`) is `open`, `dependencies.signing.held` is not true, and the signer is ready.
- **Signer held** if `dependencies.signing.held` is true. Report `sinceSeconds` as a duration and include `reason` when present. This is a no-go for new grants (grants can sit pending until the signer is released).
- **Pending grants** (`faucet.pendingGrants`) is information. It does not, by itself, mean the faucet is closed.
- HTTP 503, or `status` values such as `degraded: indexer_unavailable`, is a no-go.

### Gateway

- `/health` should be HTTP 200, `status: ok`, and `dependencies.catalog.ok`.
- Then read `/v1/models`. If HTTP is 200 and `data` is empty, treat the catalog as **empty**. A 200 is not proof that inference is available. See [network#500](https://github.com/flop-labs/network/issues/500).
- A non-empty catalog means a gateway path *looks* available. It does not prove your wallet is enrolled or that a completion will settle, and gateway spend is credited to the gateway broker, not necessarily to the buyer ([network#229](https://github.com/flop-labs/network/issues/229)).

### Explorer

Use `GET /api/health` (plain `/health` is the app shell and can 404).

- **Live** if `status` is `ok`, `writer.connected` is true, and `writer.failure` is null. Report `indexedHead` and `headLag`.
- **Writer unavailable** if the body says so, if the status is 503, or if `writer.connected` is false / `writer.failure` is set.
- Large lag (more than 64 blocks) is caution: heads may be stale.

### RPC and compatibility

- Require `chain_getBlockHash(0)` to equal the pinned genesis. Any other genesis is a no-go.
- Read `state_getRuntimeVersion.specVersion`.
- Compare that number with `SUPPORTED_SPEC_VERSIONS` in `@flop-labs/sdk`'s `dist/runtime-compatibility.js` for both the docs-pinned version and npm latest. Membership in the array matters; the RANGE max is only an envelope. `1014030` is listed as never deployed and is rejected even by SDK 0.8.0.
- Docs pins are snapshotted from [sdk-references](https://docs.flop.network/docs/sdk-references) as of 2026-11-20: `@flop-labs/cli@0.7.0`, `@flop-labs/sdk@0.7.1`, `@flop-labs/client@0.2.2`. The docs site is not CORS-open, so a browser cannot refresh that table live — re-read the page if you need a newer pin. A docs pin that does not admit the live runtime, while npm latest does, is the [network#132](https://github.com/flop-labs/network/issues/132) class of lag: tell the buyer to install npm latest.

### Session offers

From `/api/session-offers`:

- No rows: no direct session path.
- Rows with `venue: null` / `venueVerified: false`: the offer cannot be used as a reachable miner endpoint. This is the usual [network#229](https://github.com/flop-labs/network/issues/229) failure mode. Buyers who then `forceOpen` often wait out the ack window and get a refund.
- A non-null `venue` that is not `venueVerified` is caution: an endpoint is listed but unverified.
- A verified venue is the only clean direct path visible from public data.

Some miners have published an HTTPS endpoint in a public issue even when their offer still has `venue: null`. Those are recorded in `src/endpoints.js` (`KNOWN_PUBLIC_ENDPOINTS`) with the source issue. Treat them as a manual workaround, not as a signed offer venue. Do not open a session against them unless the operator invited that test.

## Verdict

- **Go** only if the RPC genesis matches and both a healthy non-empty gateway catalog and at least one verified direct venue are visible, and a published SDK admits the live runtime.
- **Caution** if a path exists but is incomplete: typically "gateway catalog is up, every offer has `venue: null`," or venues are unverified, or the docs-pinned SDK does not admit the live runtime.
- **No-go** if the RPC is unusable, or if the catalog is empty and no offer has a venue.
- **Unknown** if the core endpoints could not be read (timeout, network error, or CORS). `https://flop.network/releases.json` is one official file that is **not** CORS-open; the page will say so and this skill should fetch it with curl instead.

The faucet being closed does not by itself make a funded buyer a no-go, but it should be mentioned.

## Safety

- Time out every request (12 seconds is enough).
- If one endpoint fails, interpret the others anyway.
- Render or log API text as text, never as HTML or a shell command.
- Do not send keys, bearer tokens, mnemonics, or signed payloads.
- Devnet FLOP has no value and earns no airdrop credit.

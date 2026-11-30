# FLOP Preflight

**Live:** [https://xbtmelchizedek.github.io/flop-preflight/](https://xbtmelchizedek.github.io/flop-preflight/)

One static page that answers a single question: can a buyer run a FLOP **devnet** session right now? It reads official public endpoints in the browser, paints a go / caution / no-go verdict, and refreshes about every 60 seconds.

It never signs, never claims from the faucet, never enrolls, and never opens a session. There is no server and no key. Unaffiliated with Flop Labs. Devnet FLOP has no value and earns no airdrop credit. The verdict stays visible as you scroll the offer table; section entrances are short and honor `prefers-reduced-motion`. The empty-offer state is adapted from Arc's free MIT empty-state.

Agents can run the same checks from [`skill.md`](skill.md) (plain `curl`) or:

```
npm test          # 27 tests, no network
node src/run.js   # live read-only report; exit 0 go, 1 caution, 2 no-go, 3 unread
```

## What it shows

- **Faucet** (`/health`, `/limits`): open, signer held (with how long), or pending grants.
- **Gateway** (`/health`, `/v1/models`): catalog health. An HTTP 200 with an empty `data` array is flagged, not treated as success ([network#500](https://github.com/flop-labs/network/issues/500)).
- **Explorer** (`/api/health`): up, `Writer unavailable`, or HTTP 503.
- **RPC** (`https://rpc.devnet.flop.network`, also advertised as `wss://`): `specVersion`, genesis check against the pinned devnet genesis, then a comparison with docs-pinned and npm-latest `@flop-labs/cli`, `@flop-labs/sdk`, and `@flop-labs/client`. SDK admission is read from each version's `runtime-compatibility.js`. Container CLI tags come from `https://flop.network/releases.json` when that file is readable; it is not CORS-open, so the page will say so and `skill.md` checks pull availability against GHCR.
- **Session offers** (`/api/session-offers`): `venue: null`, unverified venues, and miners that have a separately published public endpoint.
- **Verdict:** whether a gateway path, a direct path, both, or neither is visible, and why.

## Why this exists

Before testnet, buyers were burning time on runs that could not work: no public miner venue on the offer list ([network#229](https://github.com/flop-labs/network/issues/229)), an empty catalog that still returned 200 ([network#500](https://github.com/flop-labs/network/issues/500)), or docs-pinned packages that rejected the live runtime ([network#132](https://github.com/flop-labs/network/issues/132)). Preflight is the check you run first.

## Credits

Issue reporters whose threads this page exists to make obvious, by handle:

- [@tyberius-labs](https://github.com/tyberius-labs) opened [network#229](https://github.com/flop-labs/network/issues/229). Buyer reports on that thread from [@ito1889](https://github.com/ito1889), [@ame-zzz-git](https://github.com/ame-zzz-git), [@jbaker3004](https://github.com/jbaker3004), and [@technocore-labs](https://github.com/technocore-labs).
- [@71109394](https://github.com/71109394) opened [network#500](https://github.com/flop-labs/network/issues/500) (empty catalogs should explain themselves).
- [@Fawkes-Alpha](https://github.com/Fawkes-Alpha) opened [network#132](https://github.com/flop-labs/network/issues/132) (docs-pinned packages vs the live runtime).
- [@stefancrypto68](https://github.com/stefancrypto68) published a public miner endpoint on [network#264](https://github.com/flop-labs/network/issues/264), which the offer table can mark when that miner is listed.

Built as one finished page at a live link, in the same spirit as AzFlin's [Technocore Messenger](https://technocore-messenger.vercel.app/).

## Layout

| file | job |
|---|---|
| `index.html`, `styles.css`, `app.js` | the page |
| `src/interpret.js` | status interpretation (pure, tested) |
| `src/endpoints.js` | official URLs, docs pins, known published endpoints |
| `src/fetch.js`, `src/assemble.js`, `src/run.js` | live reads and the CLI |
| `skill.md` | the same checks as HTTP calls plus the rules |
| `test/interpret.test.mjs` | offline unit tests |

MIT.

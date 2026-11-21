// Official FLOP devnet surfaces used by the page and by skill.md.
// Docs pins are a dated snapshot because docs.flop.network is not CORS-open.

export const NETWORK = "devnet";

export const GENESIS =
  "0x99c172c095340ace980631f9123544c6bebd4839f3437e463533422d8be2d631";

export const URLS = Object.freeze({
  faucetHealth: "https://faucet.flop.network/health",
  faucetLimits: "https://faucet.flop.network/limits",
  faucetChain: "https://faucet.flop.network/chain",
  gatewayHealth: "https://api.flop.network/health",
  gatewayModels: "https://api.flop.network/v1/models",
  explorerHealth: "https://explorer.devnet.flop.network/api/health",
  sessionOffers: "https://explorer.devnet.flop.network/api/session-offers?limit=100",
  rpcHttp: "https://rpc.devnet.flop.network",
  rpcWss: "wss://rpc.devnet.flop.network",
  releases: "https://flop.network/releases.json",
  npmCli: "https://registry.npmjs.org/@flop-labs/cli/latest",
  npmSdk: "https://registry.npmjs.org/@flop-labs/sdk/latest",
  npmClient: "https://registry.npmjs.org/@flop-labs/client/latest",
  docsSdkReferences: "https://docs.flop.network/docs/sdk-references",
  ghcrCliRepo: "flop-labs/flop-core/cli",
});

export const DOCS_PIN = Object.freeze({
  asOf: "2026-11-20",
  source: "https://docs.flop.network/docs/sdk-references",
  baseline: "2026-11-20-sdk-0.7.1-cli-0.7.0",
  packages: Object.freeze({
    "@flop-labs/cli": "0.7.0",
    "@flop-labs/sdk": "0.7.1",
    "@flop-labs/client": "0.2.2",
  }),
});

// Operator-published HTTPS session endpoints, cited from public issues.
// These are not signed session-offer venues; the explorer may still list venue: null.
export const KNOWN_PUBLIC_ENDPOINTS = Object.freeze([
  Object.freeze({
    miner: "5Hb5PRJPLSxLgjj776pECCADGvARcWJiPTk2sRMKwK2yLJxc",
    endpoint: "https://m1.flop.ariabrain.com",
    source: "https://github.com/flop-labs/network/issues/264",
    publishedBy: "stefancrypto68",
    note: "Operator-published HTTPS proxy to worker port 8645. Not a signed session offer.",
  }),
]);

export const ISSUES = Object.freeze({
  offers: "https://github.com/flop-labs/network/issues/229",
  emptyCatalog: "https://github.com/flop-labs/network/issues/500",
  docsPin: "https://github.com/flop-labs/network/issues/132",
});

export const FETCH_TIMEOUT_MS = 12_000;
export const REFRESH_MS = 60_000;

export function sdkCompatUrl(version) {
  return `https://unpkg.com/@flop-labs/sdk@${encodeURIComponent(version)}/dist/runtime-compatibility.js`;
}

export function knownEndpointFor(miner) {
  return KNOWN_PUBLIC_ENDPOINTS.find((row) => row.miner === miner) ?? null;
}

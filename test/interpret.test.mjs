import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  catalogRows,
  formatDuration,
  formatFlop,
  formatHead,
  interpretCompat,
  interpretExplorer,
  interpretFaucet,
  interpretGateway,
  interpretOffers,
  interpretRpc,
  interpretVerdict,
  modelMapFromCatalog,
  normalizeOffer,
  parseSupportedSpecVersions,
  shortAddr,
} from "../src/interpret.js";
import { DOCS_PIN, GENESIS } from "../src/endpoints.js";

const ok = (json, status = 200) => ({ ok: true, status, json, text: JSON.stringify(json) });
const http = (status, json, text) => ({
  ok: status >= 200 && status < 400,
  status,
  json: json ?? null,
  text: text ?? (json ? JSON.stringify(json) : ""),
});
const fail = (error, corsLikely = false) => ({
  ok: false,
  status: 0,
  json: null,
  text: "",
  error,
  corsLikely,
});

const SDK_071 = `
export const SUPPORTED_SPEC_VERSIONS = Object.freeze([1_013_000, 1_014_029]);
export const SUPPORTED_SPEC_VERSION_RANGE = Object.freeze({ min: 1_013_000, max: 1_014_029 });
`;
const SDK_080 = `
export const SUPPORTED_SPEC_VERSIONS = Object.freeze([1_013_000, 1_014_029, 1_014_031]);
export const SUPPORTED_SPEC_VERSION_RANGE = Object.freeze({ min: 1_013_000, max: 1_014_031 });
`;

describe("formatters", () => {
  it("formats durations, addresses, heads and flop amounts", () => {
    assert.equal(formatDuration(4.3 * 3600), "4h 18m");
    assert.equal(formatDuration(90), "1m");
    assert.equal(formatDuration(86400 + 3600), "1d 1h");
    assert.equal(shortAddr("5D9uTgFbaNx7YbXRcckf47xvsegyTYbMXWgLeahGY2VBWw5x"), "5D9uTg…Ww5x");
    assert.equal(formatHead(4271256), "4,271,256");
    assert.equal(formatFlop("2"), "2");
    assert.equal(formatFlop("100000000000000000000"), "100");
    assert.equal(formatFlop("25000000000000000000"), "25");
  });
});

describe("parseSupportedSpecVersions", () => {
  it("parses unpkg runtime-compatibility.js and membership", () => {
    const docs = parseSupportedSpecVersions(SDK_071);
    const latest = parseSupportedSpecVersions(SDK_080);
    assert.equal(docs.range.max, 1014029);
    assert.equal(docs.admits(1014031), false);
    assert.equal(docs.admits(1014029), true);
    assert.equal(latest.admits(1014031), true);
    assert.equal(latest.admits(1014030), false);
    assert.equal(parseSupportedSpecVersions("export const nope = 1"), null);
  });
});

describe("interpretFaucet", () => {
  const openHealth = {
    status: "ok",
    live: true,
    ready: true,
    dependencies: {
      signer: { ok: true },
      funding: { faucet: { status: "open" }, stale: false },
      signing: { held: false, reason: null, sinceSeconds: null },
    },
  };

  it("calls an open faucet with a ready signer ok, even with pending grants", () => {
    const out = interpretFaucet({
      healthResult: ok(openHealth),
      limitsResult: ok({ faucet: { status: "open", pendingGrants: 6, dailyCap: { remainingFlop: "7034450" } } }),
    });
    assert.equal(out.tone, "ok");
    assert.equal(out.label, "Open");
    assert.match(out.summary, /6 grant/);
    assert.ok(out.flags.includes("pending_grants"));
  });

  it("flags a held signer with the hold duration", () => {
    const health = structuredClone(openHealth);
    health.dependencies.signing = { held: true, reason: "signer lock", sinceSeconds: 15480 };
    const out = interpretFaucet({ healthResult: ok(health), limitsResult: ok({ faucet: { pendingGrants: 4 } }) });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "Signer held");
    assert.match(out.summary, /4h 18m/);
    assert.match(out.summary, /4 grant/);
    assert.ok(out.flags.includes("signer_held"));
  });

  it("treats a 503 health response as down", () => {
    const out = interpretFaucet({
      healthResult: http(503, { status: "degraded: indexer_unavailable" }),
    });
    assert.equal(out.tone, "nogo");
    assert.match(out.summary, /503/);
    assert.match(out.summary, /indexer_unavailable/);
  });

  it("is unknown on timeout", () => {
    const out = interpretFaucet({ healthResult: fail("timeout") });
    assert.equal(out.tone, "unknown");
    assert.match(out.summary, /timed out/);
  });
});

describe("interpretGateway", () => {
  const healthOk = ok({
    status: "ok",
    version: "2.0.0",
    connected: true,
    dependencies: { backing_service: { ok: true }, catalog: { ok: true }, settlement: { ok: true } },
  });

  it("flags an HTTP 200 empty catalog (network#500)", () => {
    const out = interpretGateway({
      healthResult: healthOk,
      modelsResult: ok({ object: "list", data: [] }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "Empty catalog");
    assert.equal(out.modelCount, 0);
    assert.ok(out.flags.includes("empty_catalog"));
    assert.match(out.summary, /#500/);
  });

  it("is ok when the catalog has models and health is ok", () => {
    const out = interpretGateway({
      healthResult: healthOk,
      modelsResult: ok({ data: [{ id: "qwen/qwen2.5-0.5b-instruct", name: "Qwen" }] }),
    });
    assert.equal(out.tone, "ok");
    assert.equal(out.modelCount, 1);
    assert.equal(out.label, "Catalog up");
  });

  it("is nogo when /health is 503 even if a stale catalog might exist", () => {
    const out = interpretGateway({
      healthResult: http(503, { status: "fail" }),
      modelsResult: ok({ data: [{ id: "x" }] }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "Down");
  });
});

describe("interpretExplorer", () => {
  it("is live when the writer is connected and lag is 0", () => {
    const out = interpretExplorer({
      healthResult: ok({
        status: "ok",
        indexedHead: 4271256,
        chainHead: 4271256,
        headLag: 0,
        writer: { connected: true, failure: null, phase: "live" },
        phase: "live",
      }),
    });
    assert.equal(out.tone, "ok");
    assert.equal(out.label, "Live");
    assert.equal(out.indexedHead, 4271256);
  });

  it("flags Writer unavailable from a 503 body", () => {
    const out = interpretExplorer({
      healthResult: http(503, { error: "Writer unavailable" }, "Writer unavailable"),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "HTTP 503");
    assert.match(out.summary, /Writer unavailable/);
  });

  it("flags a disconnected writer even on HTTP 200", () => {
    const out = interpretExplorer({
      healthResult: ok({
        status: "ok",
        writer: { connected: false, failure: "writer_stopped" },
        indexedHead: 1,
        chainHead: 10,
      }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "Writer unavailable");
    assert.match(out.summary, /writer_stopped/);
  });
});

describe("interpretRpc", () => {
  it("accepts a matching genesis and returns specVersion", () => {
    const out = interpretRpc({
      runtimeResult: ok({ jsonrpc: "2.0", result: { specName: "tzkv-runtime", specVersion: 1014031 } }),
      chainResult: ok({ jsonrpc: "2.0", result: "FLOP Devnet" }),
      genesisResult: ok({ jsonrpc: "2.0", result: GENESIS }),
      headerResult: ok({ jsonrpc: "2.0", result: { number: "0x412c8d" } }),
    });
    assert.equal(out.tone, "ok");
    assert.equal(out.specVersion, 1014031);
    assert.equal(out.blockNumber, 0x412c8d);
  });

  it("rejects a genesis mismatch", () => {
    const out = interpretRpc({
      runtimeResult: ok({ result: { specName: "tzkv-runtime", specVersion: 1014031 } }),
      genesisResult: ok({ result: "0xdead" }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "Wrong chain");
  });
});

describe("interpretOffers", () => {
  const offer = (miner, venue = null, verified = false) => ({
    offer: {
      miner,
      modelHash: "0x1a52c1abe781db051e70ae357f72bb70161ca0c092df0b618f22a9292ba63306",
      minEscrow: "2",
      expiry: "4271826",
    },
    venue,
    venueVerified: verified,
    publishedAt: 1795264832482,
    onChainFacts: { active: true, blacklisted: false, reliability: { lastFailedAcks: 2, settledCount: 41 } },
  });

  it("flags an all-null venue list as nogo (network#229)", () => {
    const out = interpretOffers({
      offersResult: ok({
        data: [
          offer("5D9uTgFbaNx7YbXRcckf47xvsegyTYbMXWgLeahGY2VBWw5x"),
          offer("5CkRhRitopChdsx11T19dktAXJAGKkjM1CU53deGqdqRB2s6"),
        ],
        pagination: { total: 2, hasMore: false },
      }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "No venues");
    assert.equal(out.usableDirect, false);
    assert.ok(out.flags.includes("all_venues_null"));
    assert.match(out.summary, /#229/);
    assert.equal(out.rows[0].venueFlag, "null");
  });

  it("flags unverified venues separately from verified ones", () => {
    const unverified = interpretOffers({
      offersResult: ok({ data: [offer("5D9uTgFbaNx7YbXRcckf47xvsegyTYbMXWgLeahGY2VBWw5x", "https://miner.example", false)] }),
    });
    assert.equal(unverified.tone, "caution");
    assert.equal(unverified.usableDirect, true);
    assert.equal(unverified.rows[0].venueFlag, "unverified");

    const verified = interpretOffers({
      offersResult: ok({ data: [offer("5D9uTgFbaNx7YbXRcckf47xvsegyTYbMXWgLeahGY2VBWw5x", "https://miner.example", true)] }),
    });
    assert.equal(verified.tone, "ok");
    assert.equal(verified.rows[0].venueFlag, "verified");
  });

  it("marks a miner that has a known published endpoint even when venue is null", () => {
    const out = interpretOffers({
      offersResult: ok({
        data: [offer("5Hb5PRJPLSxLgjj776pECCADGvARcWJiPTk2sRMKwK2yLJxc")],
      }),
    });
    assert.equal(out.tone, "nogo");
    assert.equal(out.rows[0].knownEndpoint, "https://m1.flop.ariabrain.com");
    assert.match(out.summary, /separately published endpoint/);
  });

  it("resolves model names from the catalog map", () => {
    const catalog = modelMapFromCatalog({
      data: [
        {
          id: "qwen/qwen2.5-0.5b-instruct",
          "x-flop": {
            registry_model: "Qwen/Qwen2.5-0.5B-Instruct",
            model_hash: "0x1a52c1abe781db051e70ae357f72bb70161ca0c092df0b618f22a9292ba63306",
          },
        },
      ],
    });
    const row = normalizeOffer(offer("5D9uTgFbaNx7YbXRcckf47xvsegyTYbMXWgLeahGY2VBWw5x"), catalog, 4271000);
    assert.equal(row.modelName, "Qwen/Qwen2.5-0.5B-Instruct");
    assert.equal(row.expiresInBlocks, 826);
  });

  it("treats an empty offer list as nogo", () => {
    const out = interpretOffers({ offersResult: ok({ data: [], pagination: { total: 0 } }) });
    assert.equal(out.tone, "nogo");
    assert.equal(out.label, "No offers");
  });
});

describe("interpretCompat", () => {
  const rpc = { specVersion: 1014031, tone: "ok" };
  const npmLatest = { "@flop-labs/cli": "0.7.2", "@flop-labs/sdk": "0.8.0", "@flop-labs/client": "0.2.2" };

  it("warns when the docs-pinned SDK does not admit the live runtime but npm latest does", () => {
    const out = interpretCompat({
      rpc,
      docsPin: DOCS_PIN,
      npmLatest,
      sdkDocsCompat: parseSupportedSpecVersions(SDK_071),
      sdkLatestCompat: parseSupportedSpecVersions(SDK_080),
      releasesResult: fail("Failed to fetch", true),
    });
    assert.equal(out.tone, "caution");
    assert.equal(out.docsAdmits, false);
    assert.equal(out.latestAdmits, true);
    assert.ok(out.flags.includes("docs_pin_stale"));
    assert.ok(out.flags.includes("releases_cors"));
    assert.match(out.summary, /1014031/);
    assert.match(out.summary, /#132/);
  });

  it("is nogo when no published SDK admits the runtime", () => {
    const out = interpretCompat({
      rpc,
      docsPin: DOCS_PIN,
      npmLatest,
      sdkDocsCompat: parseSupportedSpecVersions(SDK_071),
      sdkLatestCompat: parseSupportedSpecVersions(SDK_071),
    });
    assert.equal(out.tone, "nogo");
    assert.ok(out.flags.includes("sdk_does_not_admit"));
  });

  it("reads a container CLI version from releases.json", () => {
    const out = interpretCompat({
      rpc,
      docsPin: DOCS_PIN,
      npmLatest,
      sdkDocsCompat: parseSupportedSpecVersions(SDK_080),
      sdkLatestCompat: parseSupportedSpecVersions(SDK_080),
      releasesResult: ok({ cli: { latest: "0.1.418", image: "ghcr.io/flop-labs/flop-core/cli:v0.1.418", minimum: "0.1.172" } }),
    });
    assert.equal(out.tone, "ok");
    assert.equal(out.container.latest, "0.1.418");
    assert.equal(out.releasesLabel, "ok");
    assert.ok(out.flags.includes("pin_behind_npm"));
    assert.match(out.summary, /admitted/);
  });
});

describe("interpretVerdict", () => {
  const rpcOk = { tone: "ok", specVersion: 1014031, summary: "RPC is live: tzkv-runtime 1014031, genesis matches." };
  const faucetOk = { tone: "ok", summary: "Faucet is open and the signer is ready." };
  const gatewayOk = { tone: "ok", summary: "Gateway is up with 3 model(s) in the catalog.", modelCount: 3 };
  const gatewayEmpty = { tone: "nogo", summary: "Gateway /v1/models returned HTTP 200 with an empty catalog.", modelCount: 0 };
  const offersNone = {
    tone: "nogo",
    summary: "12 offer(s) from 5 miner(s), all with venue: null.",
    rows: [{ venue: null, venueVerified: false }],
    usableDirect: false,
  };
  const offersVerified = {
    tone: "ok",
    summary: "1 offer(s) have a verified venue.",
    rows: [{ venue: "https://x", venueVerified: true }],
    usableDirect: true,
  };
  const compatOk = { tone: "ok", latestAdmits: true, summary: "Runtime 1014031 is admitted." };
  const compatStale = {
    tone: "caution",
    latestAdmits: true,
    summary: "Docs-pinned @flop-labs/sdk 0.7.1 does not admit runtime 1014031.",
  };

  it("is caution when the gateway is up but every offer has a null venue", () => {
    const out = interpretVerdict({
      faucet: faucetOk,
      gateway: gatewayOk,
      explorer: { tone: "ok", summary: "Explorer is live." },
      rpc: rpcOk,
      offers: offersNone,
      compat: compatStale,
    });
    assert.equal(out.tone, "caution");
    assert.match(out.headline, /Gateway looks up/i);
    assert.match(out.explanation, /direct/i);
    assert.equal(out.paths.gateway, true);
    assert.equal(out.paths.directVerified, false);
  });

  it("is nogo when the catalog is empty and no offer has a venue", () => {
    const out = interpretVerdict({
      faucet: faucetOk,
      gateway: gatewayEmpty,
      explorer: { tone: "ok", summary: "Explorer is live." },
      rpc: rpcOk,
      offers: offersNone,
      compat: compatOk,
    });
    assert.equal(out.tone, "nogo");
    assert.match(out.headline, /cannot run a session/i);
  });

  it("is ok when a verified venue and a healthy gateway are both visible", () => {
    const out = interpretVerdict({
      faucet: faucetOk,
      gateway: gatewayOk,
      explorer: { tone: "ok", summary: "Explorer is live." },
      rpc: rpcOk,
      offers: offersVerified,
      compat: compatOk,
    });
    assert.equal(out.tone, "ok");
    assert.match(out.headline, /Yes/);
  });

  it("is nogo when the RPC is on the wrong chain", () => {
    const out = interpretVerdict({
      faucet: faucetOk,
      gateway: gatewayOk,
      rpc: { tone: "nogo", summary: "RPC genesis does not match." },
      offers: offersVerified,
      compat: compatOk,
    });
    assert.equal(out.tone, "nogo");
    assert.match(out.headline, /RPC is not usable/);
  });
});

describe("catalogRows", () => {
  it("accepts data, models, or a raw array", () => {
    assert.equal(catalogRows({ data: [1, 2] }).length, 2);
    assert.equal(catalogRows({ models: [1] }).length, 1);
    assert.equal(catalogRows([1, 2, 3]).length, 3);
    assert.equal(catalogRows(null).length, 0);
  });
});

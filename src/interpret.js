// Pure status-interpretation for FLOP Preflight. No I/O. Safe to test offline.

import { GENESIS, ISSUES, KNOWN_PUBLIC_ENDPOINTS, knownEndpointFor } from "./endpoints.js";

export const TONES = Object.freeze(["ok", "caution", "nogo", "unknown"]);

export function formatDuration(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return null;
  let s = Math.max(0, Math.floor(Number(seconds)));
  const d = Math.floor(s / 86400);
  s %= 86400;
  const h = Math.floor(s / 3600);
  s %= 3600;
  const m = Math.floor(s / 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h || d) parts.push(`${h}h`);
  if (m || (!d && !h)) parts.push(`${m}m`);
  return parts.join(" ");
}

export function shortAddr(ss58, head = 6, tail = 4) {
  if (!ss58 || typeof ss58 !== "string") return "—";
  if (ss58.length <= head + tail + 1) return ss58;
  return `${ss58.slice(0, head)}…${ss58.slice(-tail)}`;
}

export function formatHead(n) {
  if (n == null || n === "") return "—";
  const num = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(num)) return String(n);
  return Math.trunc(num).toLocaleString("en-US");
}

export function formatFlop(raw) {
  if (raw == null || raw === "") return null;
  const s = String(raw);
  if (!/^\d+$/.test(s)) return s;
  if (s.length <= 12) return s;
  const neg = false;
  const pad = s.padStart(19, "0");
  const whole = pad.slice(0, -18).replace(/^0+(?=\d)/, "") || "0";
  const frac = pad.slice(-18).replace(/0+$/, "");
  const body = frac ? `${whole}.${frac}` : whole;
  return neg ? `-${body}` : body;
}

export function formatWhen(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return null;
  const t = Number(ms);
  // Accept seconds accidentally passed as ms-sized values only if obviously seconds.
  const epochMs = t < 1e12 ? t * 1000 : t;
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function parseSupportedSpecVersions(jsText) {
  if (!jsText || typeof jsText !== "string") return null;
  const m = jsText.match(/export const SUPPORTED_SPEC_VERSIONS\s*=\s*Object\.freeze\(\[([^\]]+)\]\)/);
  if (!m) return null;
  const versions = [...m[1].matchAll(/(\d[\d_]*)/g)].map((x) => Number(x[1].replaceAll("_", "")));
  if (!versions.length || versions.some((n) => !Number.isInteger(n))) return null;
  const rangeMatch = jsText.match(/SUPPORTED_SPEC_VERSION_RANGE\s*=\s*Object\.freeze\(\{\s*min:\s*([\d_]+)\s*,\s*max:\s*([\d_]+)\s*\}\)/);
  const range = rangeMatch
    ? { min: Number(rangeMatch[1].replaceAll("_", "")), max: Number(rangeMatch[2].replaceAll("_", "")) }
    : { min: Math.min(...versions), max: Math.max(...versions) };
  return { versions, range, admits: (spec) => versions.includes(Number(spec)) };
}

export function modelMapFromCatalog(modelsJson) {
  const map = new Map();
  const rows = catalogRows(modelsJson);
  for (const row of rows) {
    const xf = row?.["x-flop"] || {};
    const hash = xf.model_hash || row.model_hash || row.modelHash;
    const name = xf.registry_model || row.name || row.id || row.canonical_slug;
    if (hash) map.set(String(hash).toLowerCase(), name || String(hash));
    if (row.id) map.set(String(row.id).toLowerCase(), name || row.id);
  }
  return map;
}

export function catalogRows(modelsJson) {
  if (!modelsJson) return [];
  if (Array.isArray(modelsJson)) return modelsJson;
  if (Array.isArray(modelsJson.data)) return modelsJson.data;
  if (Array.isArray(modelsJson.models)) return modelsJson.models;
  return [];
}

function httpFail(result, name) {
  if (!result) return { tone: "unknown", label: "Not checked", summary: `${name} was not fetched.` };
  if (result.error) {
    const cors = result.corsLikely ? " This endpoint may be blocking the browser (CORS)." : "";
    const why = result.error === "timeout" ? `timed out` : `unreachable (${result.error})`;
    return { tone: "unknown", label: "Unreachable", summary: `${name} ${why}.${cors}` };
  }
  return null;
}

export function interpretFaucet({ healthResult, limitsResult } = {}) {
  const fail = httpFail(healthResult, "Faucet /health");
  if (fail && !healthResult?.json) {
    return { id: "faucet", ...fail, facts: [], flags: [] };
  }

  const status = healthResult?.status ?? 0;
  const health = healthResult?.json;
  const limits = limitsResult?.json;
  const facts = [];
  const flags = [];

  if (status >= 500) {
    const msg = (health && (health.status || health.message || health.error)) || healthResult?.text || `HTTP ${status}`;
    return {
      id: "faucet",
      tone: "nogo",
      label: "Down",
      summary: `Faucet /health returned HTTP ${status}: ${String(msg).slice(0, 180)}`,
      facts: [{ k: "HTTP", v: String(status) }],
      flags: ["http_error"],
    };
  }

  const signing = health?.dependencies?.signing || {};
  const funding = health?.dependencies?.funding || {};
  const faucetFunding = funding.faucet || {};
  const pending = limits?.faucet?.pendingGrants ?? health?.pendingGrants ?? null;
  const faucetStatus = faucetFunding.status || limits?.faucet?.status || health?.status;
  const held = signing.held === true;
  const since = formatDuration(signing.sinceSeconds);
  const remaining = limits?.faucet?.dailyCap?.remainingFlop;

  if (health?.live != null) facts.push({ k: "Live", v: health.live ? "yes" : "no" });
  if (health?.ready != null) facts.push({ k: "Ready", v: health.ready ? "yes" : "no" });
  if (faucetStatus) facts.push({ k: "Funding", v: String(faucetStatus) });
  facts.push({ k: "Signer", v: held ? `held${since ? ` for ${since}` : ""}${signing.reason ? ` (${signing.reason})` : ""}` : "ready" });
  if (pending != null) facts.push({ k: "Pending grants", v: String(pending) });
  if (remaining != null) facts.push({ k: "Daily remaining", v: `${remaining} FLOP` });
  if (limits?.stale === true || funding.stale === true) facts.push({ k: "Snapshot", v: "stale" });

  if (held) {
    flags.push("signer_held");
    return {
      id: "faucet",
      tone: "nogo",
      label: "Signer held",
      summary: `Faucet signer is held${since ? ` (${since})` : ""}${signing.reason ? `: ${signing.reason}` : ""}.${pending ? ` ${pending} grant(s) pending.` : ""}`,
      facts,
      flags,
    };
  }

  if (faucetStatus && faucetStatus !== "open") {
    flags.push("not_open");
    return {
      id: "faucet",
      tone: "nogo",
      label: String(faucetStatus),
      summary: `Faucet funding status is "${faucetStatus}".${pending ? ` ${pending} grant(s) pending.` : ""}`,
      facts,
      flags,
    };
  }

  if (health?.ready === false || health?.dependencies?.signer?.ok === false) {
    flags.push("not_ready");
    return {
      id: "faucet",
      tone: "caution",
      label: "Not ready",
      summary: "Faucet answered but is not ready to sign grants.",
      facts,
      flags,
    };
  }

  const pendingNote = pending ? ` ${pending} grant(s) pending.` : "";
  return {
    id: "faucet",
    tone: "ok",
    label: "Open",
    summary: `Faucet is open and the signer is ready.${pendingNote}`,
    facts,
    flags: pending ? ["pending_grants"] : [],
  };
}

export function interpretGateway({ healthResult, modelsResult } = {}) {
  const facts = [];
  const flags = [];
  const healthFail = httpFail(healthResult, "Gateway /health");
  const modelsFail = httpFail(modelsResult, "Gateway /v1/models");

  if (healthFail && !healthResult?.json && modelsFail && !modelsResult?.json) {
    return { id: "gateway", ...healthFail, facts, flags };
  }

  const healthStatus = healthResult?.status ?? 0;
  const health = healthResult?.json;
  if (healthStatus >= 500) {
    return {
      id: "gateway",
      tone: "nogo",
      label: "Down",
      summary: `Gateway /health returned HTTP ${healthStatus}.`,
      facts: [{ k: "HTTP", v: String(healthStatus) }],
      flags: ["http_error"],
    };
  }

  if (health) {
    if (health.version) facts.push({ k: "Version", v: String(health.version) });
    if (health.network?.status) facts.push({ k: "Network", v: String(health.network.status) });
    const deps = health.dependencies || {};
    for (const key of ["backing_service", "catalog", "settlement", "storage"]) {
      if (deps[key]) facts.push({ k: key.replaceAll("_", " "), v: deps[key].ok ? "ok" : "not ok" });
    }
    if (health.status && health.status !== "ok") flags.push("health_not_ok");
    if (health.connected === false) flags.push("not_connected");
    if (deps.catalog && deps.catalog.ok === false) flags.push("catalog_dep_bad");
  }

  const modelsStatus = modelsResult?.status ?? 0;
  const rows = catalogRows(modelsResult?.json);
  const emptyOn200 = modelsStatus === 200 && rows.length === 0;
  if (modelsStatus) facts.push({ k: "Catalog HTTP", v: String(modelsStatus) });
  facts.push({ k: "Models", v: modelsResult?.json ? String(rows.length) : "unread" });

  if (emptyOn200) {
    flags.push("empty_catalog");
    return {
      id: "gateway",
      tone: "nogo",
      label: "Empty catalog",
      summary: `Gateway /v1/models returned HTTP 200 with an empty catalog. That is not proof inference is available (network#500).`,
      facts,
      flags,
      issue: ISSUES.emptyCatalog,
      modelCount: 0,
      models: [],
    };
  }

  if (modelsFail && !modelsResult?.json) {
    flags.push("catalog_unread");
    const healthOk = health && health.status === "ok" && health.dependencies?.catalog?.ok !== false;
    return {
      id: "gateway",
      tone: healthOk ? "caution" : "unknown",
      label: healthOk ? "Catalog unread" : "Unreachable",
      summary: `${modelsFail.summary} Health ${healthOk ? "looks ok" : "is also unclear"}.`,
      facts,
      flags,
    };
  }

  if (modelsStatus >= 400) {
    flags.push("catalog_http_error");
    return {
      id: "gateway",
      tone: "nogo",
      label: "Catalog error",
      summary: `Gateway /v1/models returned HTTP ${modelsStatus}.`,
      facts,
      flags,
    };
  }

  const healthBad =
    (health && health.status && health.status !== "ok") ||
    health?.connected === false ||
    health?.dependencies?.backing_service?.ok === false ||
    health?.dependencies?.catalog?.ok === false;

  if (healthBad) {
    return {
      id: "gateway",
      tone: "caution",
      label: "Degraded",
      summary: `Gateway catalog lists ${rows.length} model(s), but /health is not fully ok.`,
      facts,
      flags,
      modelCount: rows.length,
      models: rows.map((r) => r.id || r.name).filter(Boolean),
    };
  }

  return {
    id: "gateway",
    tone: rows.length ? "ok" : "caution",
    label: "Catalog up",
    summary: `Gateway is up with ${rows.length} model(s) in the catalog.`,
    facts,
    flags,
    modelCount: rows.length,
    models: rows.map((r) => r.id || r.name).filter(Boolean),
  };
}

export function interpretExplorer({ healthResult } = {}) {
  const fail = httpFail(healthResult, "Explorer /api/health");
  if (fail && !healthResult?.json && !healthResult?.text) {
    return { id: "explorer", ...fail, facts: [], flags: [] };
  }

  const status = healthResult?.status ?? 0;
  const text = healthResult?.text || "";
  const body = healthResult?.json;
  const facts = [];
  const flags = [];
  const writerPhrase = /writer unavailable/i.test(text) || /writer unavailable/i.test(JSON.stringify(body || {}));

  if (status === 503 || writerPhrase) {
    flags.push(status === 503 ? "http_503" : "writer_unavailable_text");
    return {
      id: "explorer",
      tone: "nogo",
      label: status === 503 ? "HTTP 503" : "Writer unavailable",
      summary: writerPhrase
        ? `Explorer reported "Writer unavailable"${status ? ` (HTTP ${status})` : ""}.`
        : `Explorer /api/health returned HTTP 503.`,
      facts: [{ k: "HTTP", v: String(status || "—") }],
      flags,
    };
  }

  if (status >= 400) {
    return {
      id: "explorer",
      tone: "nogo",
      label: `HTTP ${status}`,
      summary: `Explorer /api/health returned HTTP ${status}.`,
      facts: [{ k: "HTTP", v: String(status) }],
      flags: ["http_error"],
    };
  }

  const writer = body?.writer || {};
  if (body?.indexedHead != null) facts.push({ k: "Indexed head", v: formatHead(body.indexedHead) });
  if (body?.chainHead != null) facts.push({ k: "Chain head", v: formatHead(body.chainHead) });
  const lag = body?.headLag ?? (body?.chainHead != null && body?.indexedHead != null ? body.chainHead - body.indexedHead : null);
  if (lag != null) facts.push({ k: "Lag", v: `${lag} block(s)` });
  if (writer.connected != null) facts.push({ k: "Writer", v: writer.connected ? "connected" : "disconnected" });
  if (writer.failure) facts.push({ k: "Writer failure", v: String(writer.failure) });
  if (body?.phase) facts.push({ k: "Phase", v: String(body.phase) });

  if (writer.connected === false || writer.failure) {
    flags.push("writer_unavailable");
    return {
      id: "explorer",
      tone: "nogo",
      label: "Writer unavailable",
      summary: `Explorer writer is ${writer.connected === false ? "disconnected" : "failing"}${writer.failure ? `: ${writer.failure}` : ""}.`,
      facts,
      flags,
    };
  }

  if (body?.status && body.status !== "ok") {
    flags.push("status_not_ok");
    return {
      id: "explorer",
      tone: "caution",
      label: String(body.status),
      summary: `Explorer status is "${body.status}".`,
      facts,
      flags,
    };
  }

  if (lag != null && lag > 64) {
    flags.push("lag");
    return {
      id: "explorer",
      tone: "caution",
      label: `Lag ${lag}`,
      summary: `Explorer is up but lagging ${lag} blocks behind the chain head.`,
      facts,
      flags,
    };
  }

  return {
    id: "explorer",
    tone: "ok",
    label: "Live",
    summary: `Explorer is live${body?.indexedHead != null ? ` at head ${formatHead(body.indexedHead)}` : ""}${lag != null ? `, lag ${lag}` : ""}.`,
    facts,
    flags,
    indexedHead: body?.indexedHead ?? null,
  };
}

export function interpretRpc({ runtimeResult, chainResult, genesisResult, headerResult } = {}) {
  const fail = httpFail(runtimeResult, "RPC");
  const runtime = unwrapRpc(runtimeResult?.json);
  if (fail && !runtime) {
    return { id: "rpc", ...fail, facts: [], flags: [], specVersion: null };
  }
  if (runtimeResult?.json?.error) {
    return {
      id: "rpc",
      tone: "nogo",
      label: "RPC error",
      summary: `RPC state_getRuntimeVersion failed: ${runtimeResult.json.error.message || JSON.stringify(runtimeResult.json.error)}`,
      facts: [],
      flags: ["rpc_error"],
      specVersion: null,
    };
  }

  const facts = [];
  const flags = [];
  const specVersion = runtime?.specVersion ?? null;
  const specName = runtime?.specName ?? null;
  const chain = unwrapRpc(chainResult?.json);
  const genesis = unwrapRpc(genesisResult?.json);
  const header = unwrapRpc(headerResult?.json);
  const blockNumber = header?.number != null ? Number.parseInt(header.number, 16) : null;

  if (specName) facts.push({ k: "Runtime", v: specName });
  if (specVersion != null) facts.push({ k: "specVersion", v: String(specVersion) });
  if (chain) facts.push({ k: "Chain", v: String(chain) });
  if (blockNumber != null && Number.isFinite(blockNumber)) facts.push({ k: "Head", v: formatHead(blockNumber) });
  if (genesis) facts.push({ k: "Genesis", v: shortAddr(String(genesis), 8, 6) });

  if (genesis && String(genesis).toLowerCase() !== GENESIS.toLowerCase()) {
    flags.push("genesis_mismatch");
    return {
      id: "rpc",
      tone: "nogo",
      label: "Wrong chain",
      summary: `RPC genesis ${genesis} does not match the pinned FLOP devnet genesis.`,
      facts,
      flags,
      specVersion,
      genesis,
      blockNumber,
    };
  }

  if (specVersion == null) {
    return {
      id: "rpc",
      tone: "unknown",
      label: "No specVersion",
      summary: "RPC answered but did not return a specVersion.",
      facts,
      flags: ["missing_spec"],
      specVersion: null,
      genesis,
      blockNumber,
    };
  }

  return {
    id: "rpc",
    tone: "ok",
    label: "Live",
    summary: `RPC is live: ${specName || "runtime"} ${specVersion}${genesis ? ", genesis matches" : ""}.`,
    facts,
    flags,
    specVersion,
    specName,
    genesis,
    blockNumber,
  };
}

function unwrapRpc(json) {
  if (json == null) return null;
  if (Array.isArray(json)) return null;
  if (Object.prototype.hasOwnProperty.call(json, "result")) return json.result;
  return json;
}

export function interpretOffers({ offersResult, catalog, chainHead } = {}) {
  const fail = httpFail(offersResult, "Explorer session-offers");
  if (fail && !offersResult?.json) {
    return { id: "offers", ...fail, facts: [], flags: [], rows: [], usableDirect: false };
  }
  if ((offersResult?.status ?? 0) >= 400) {
    return {
      id: "offers",
      tone: "nogo",
      label: `HTTP ${offersResult.status}`,
      summary: `Explorer /api/session-offers returned HTTP ${offersResult.status}.`,
      facts: [{ k: "HTTP", v: String(offersResult.status) }],
      flags: ["http_error"],
      rows: [],
      usableDirect: false,
    };
  }

  const payload = offersResult.json;
  const list = Array.isArray(payload) ? payload : payload?.data || [];
  const total = payload?.pagination?.total ?? list.length;
  const models = catalog instanceof Map ? catalog : modelMapFromCatalog(catalog);
  const facts = [];
  const flags = [];
  const rows = list.map((item) => normalizeOffer(item, models, chainHead));

  const withVenue = rows.filter((r) => r.venue);
  const verified = rows.filter((r) => r.venue && r.venueVerified);
  const unverified = rows.filter((r) => r.venue && !r.venueVerified);
  const nullVenue = rows.filter((r) => !r.venue);
  const knownHits = rows.filter((r) => r.knownEndpoint);
  const miners = new Set(rows.map((r) => r.miner).filter(Boolean));

  facts.push({ k: "Offers", v: `${rows.length}${total != null && total !== rows.length ? ` of ${total}` : ""}` });
  facts.push({ k: "Miners", v: String(miners.size) });
  facts.push({ k: "With venue", v: String(withVenue.length) });
  facts.push({ k: "Verified venues", v: String(verified.length) });
  if (knownHits.length) facts.push({ k: "Known published endpoints", v: String(new Set(knownHits.map((r) => r.miner)).size) });

  if (rows.length === 0) {
    flags.push("no_offers");
    return {
      id: "offers",
      tone: "nogo",
      label: "No offers",
      summary: "Explorer lists no session offers. A direct session has nothing to attach to (network#229).",
      facts,
      flags,
      rows,
      usableDirect: false,
      issue: ISSUES.offers,
    };
  }

  if (withVenue.length === 0) {
    flags.push("all_venues_null");
    const knownNote = knownHits.length
      ? ` ${new Set(knownHits.map((r) => r.miner)).size} offering miner(s) have a separately published endpoint, but it is not on the offer.`
      : "";
    return {
      id: "offers",
      tone: "nogo",
      label: "No venues",
      summary: `${rows.length} offer(s) from ${miners.size} miner(s), all with venue: null. The SDK cannot reach a miner from the offer list alone (network#229).${knownNote}`,
      facts,
      flags,
      rows,
      usableDirect: false,
      issue: ISSUES.offers,
    };
  }

  if (verified.length === 0) {
    flags.push("unverified_venues");
    return {
      id: "offers",
      tone: "caution",
      label: "Unverified venues",
      summary: `${withVenue.length} offer(s) list a venue, but none are marked venueVerified. Treat those endpoints as unverified (network#229).`,
      facts,
      flags,
      rows,
      usableDirect: true,
      issue: ISSUES.offers,
    };
  }

  return {
    id: "offers",
    tone: "ok",
    label: "Venues listed",
    summary: `${verified.length} offer(s) have a verified venue; ${unverified.length} unverified; ${nullVenue.length} with no venue.`,
    facts,
    flags,
    rows,
    usableDirect: true,
  };
}

export function normalizeOffer(item, models = new Map(), chainHead = null) {
  const offer = item?.offer || item || {};
  const miner = offer.miner || item?.miner || null;
  const venue = item?.venue ?? offer.venue ?? null;
  const venueVerified = item?.venueVerified === true;
  const modelHash = offer.modelHash || offer.model_hash || null;
  const modelName = modelHash ? models.get(String(modelHash).toLowerCase()) || null : null;
  const known = miner ? knownEndpointFor(miner) : null;
  const expiryBlock = offer.expiry != null ? Number(offer.expiry) : null;
  const facts = item?.onChainFacts || {};
  return {
    miner,
    modelHash,
    modelName,
    venue: venue || null,
    venueVerified,
    venueFlag: !venue ? "null" : venueVerified ? "verified" : "unverified",
    knownEndpoint: known ? known.endpoint : null,
    knownSource: known ? known.source : null,
    minEscrow: offer.minEscrow ?? null,
    minEscrowFlop: formatFlop(offer.minEscrow),
    maxTurns: offer.maxTurns ?? null,
    expiryBlock: Number.isFinite(expiryBlock) ? expiryBlock : null,
    expiresInBlocks: Number.isFinite(expiryBlock) && Number.isFinite(chainHead) ? expiryBlock - chainHead : null,
    publishedAt: formatWhen(item?.publishedAt),
    active: facts.active,
    blacklisted: facts.blacklisted,
    lastFailedAcks: facts.reliability?.lastFailedAcks ?? null,
    settledCount: facts.reliability?.settledCount ?? null,
  };
}

export function interpretCompat({ rpc, docsPin, npmLatest, sdkDocsCompat, sdkLatestCompat, releasesResult } = {}) {
  const facts = [];
  const flags = [];
  const specVersion = rpc?.specVersion ?? null;
  const docs = docsPin?.packages || {};
  const npm = npmLatest || {};
  const docsSdk = docs["@flop-labs/sdk"];
  const npmSdk = npm["@flop-labs/sdk"];
  const npmCli = npm["@flop-labs/cli"];
  const npmClient = npm["@flop-labs/client"];

  if (specVersion != null) facts.push({ k: "Live specVersion", v: String(specVersion) });
  if (docsPin?.asOf) facts.push({ k: "Docs pin date", v: `${docsPin.asOf} (${docsPin.baseline || "sdk-references"})` });
  for (const pkg of ["@flop-labs/cli", "@flop-labs/sdk", "@flop-labs/client"]) {
    facts.push({ k: `${pkg} docs pin`, v: docs[pkg] || "—" });
    facts.push({ k: `${pkg} npm latest`, v: npm[pkg] || "unread" });
  }

  const docsAdmits = sdkDocsCompat && specVersion != null ? sdkDocsCompat.admits(specVersion) : null;
  const latestAdmits = sdkLatestCompat && specVersion != null ? sdkLatestCompat.admits(specVersion) : null;
  if (sdkDocsCompat && docsSdk) {
    facts.push({
      k: `SDK ${docsSdk} admits live runtime`,
      v: docsAdmits == null ? "unknown" : docsAdmits ? "yes" : `no (max ${sdkDocsCompat.range?.max ?? "?"})`,
    });
  }
  if (sdkLatestCompat && npmSdk) {
    facts.push({
      k: `SDK ${npmSdk} admits live runtime`,
      v: latestAdmits == null ? "unknown" : latestAdmits ? "yes" : `no (max ${sdkLatestCompat.range?.max ?? "?"})`,
    });
  }

  let releasesLabel = "unread";
  let container = null;
  if (releasesResult?.error || (releasesResult && !releasesResult.json && releasesResult.corsLikely)) {
    releasesLabel = "blocked";
    flags.push("releases_cors");
    facts.push({
      k: "Container CLI",
      v: "releases.json is not readable in the browser (no Access-Control-Allow-Origin). Use skill.md to check it.",
    });
  } else if (releasesResult?.json?.cli) {
    container = releasesResult.json.cli;
    releasesLabel = "ok";
    facts.push({ k: "Container CLI latest", v: String(container.latest) });
    if (container.image) facts.push({ k: "Container image", v: String(container.image) });
    if (container.minimum) facts.push({ k: "Container CLI minimum", v: String(container.minimum) });
  } else if (releasesResult?.error) {
    facts.push({ k: "Container CLI", v: `releases.json failed: ${releasesResult.error}` });
  }

  const pinMismatch = [];
  for (const pkg of ["@flop-labs/cli", "@flop-labs/sdk", "@flop-labs/client"]) {
    if (docs[pkg] && npm[pkg] && docs[pkg] !== npm[pkg]) pinMismatch.push(`${pkg} ${docs[pkg]} → ${npm[pkg]}`);
  }

  let tone = "ok";
  let label = "Compatible";
  let summary = "Live runtime lines up with a published SDK.";
  if (specVersion == null) {
    tone = "unknown";
    label = "Runtime unread";
    summary = "Cannot compare package versions until the RPC specVersion is known.";
  } else if (docsAdmits === false && latestAdmits === true) {
    tone = "caution";
    label = "Upgrade SDK";
    flags.push("docs_pin_stale");
    summary = `Docs-pinned @flop-labs/sdk ${docsSdk} does not admit runtime ${specVersion} (admits ≤ ${sdkDocsCompat.range?.max}). npm latest ${npmSdk} does. This is the network#132 class of docs lag.`;
  } else if (docsAdmits === false && latestAdmits === false) {
    tone = "nogo";
    label = "SDK lag";
    flags.push("sdk_does_not_admit");
    summary = `Neither docs-pinned SDK ${docsSdk} nor npm latest ${npmSdk} lists runtime ${specVersion}.`;
  } else if (docsAdmits === false && latestAdmits == null) {
    tone = "caution";
    label = "Docs pin stale";
    flags.push("docs_pin_stale");
    summary = `Docs-pinned @flop-labs/sdk ${docsSdk} does not admit runtime ${specVersion}. npm latest compatibility was not read.`;
  } else if (docsAdmits === true || latestAdmits === true) {
    tone = "ok";
    label = "Compatible";
    if (pinMismatch.length) flags.push("pin_behind_npm");
    const who = docsAdmits ? `docs-pinned @flop-labs/sdk ${docsSdk}` : `npm @flop-labs/sdk ${npmSdk}`;
    const lag = pinMismatch.length ? ` Docs pins lag npm (${pinMismatch.join("; ")}); the docs-pinned SDK still admits this runtime.` : "";
    summary = `Runtime ${specVersion} is admitted by ${who}.${lag}`;
  } else {
    tone = "unknown";
    label = "Compat unread";
    summary = "Could not read SDK runtime-compatibility metadata.";
  }

  return {
    id: "compat",
    tone,
    label,
    summary,
    facts,
    flags,
    docsAdmits,
    latestAdmits,
    npmLatest: { cli: npmCli, sdk: npmSdk, client: npmClient },
    docsPin: docs,
    container,
    releasesLabel,
    issue: tone === "ok" ? null : ISSUES.docsPin,
  };
}

export function interpretVerdict({ faucet, gateway, explorer, rpc, offers, compat } = {}) {
  const paths = {
    chain: rpc?.tone === "ok",
    gateway: gateway?.tone === "ok" && (gateway.modelCount ?? 0) > 0,
    directVerified: offers?.rows?.some((r) => r.venue && r.venueVerified) === true,
    directUnverified: offers?.rows?.some((r) => r.venue && !r.venueVerified) === true,
    faucet: faucet?.tone === "ok",
  };

  const reasons = [];
  if (!paths.chain) reasons.push(rpc?.summary || "The public RPC is not confirmed live.");
  if (gateway) reasons.push(`Gateway: ${gateway.summary}`);
  if (offers) reasons.push(`Direct: ${offers.summary}`);
  if (faucet) reasons.push(`Faucet: ${faucet.summary}`);
  if (compat && compat.tone !== "ok") reasons.push(`Compat: ${compat.summary}`);
  if (explorer && explorer.tone !== "ok") reasons.push(`Explorer: ${explorer.summary}`);

  const anyDirect = paths.directVerified || paths.directUnverified;
  const anySession = paths.gateway || anyDirect;

  if (rpc?.tone === "unknown" && !anySession) {
    return {
      tone: "unknown",
      headline: "Not enough signal",
      explanation: "One or more core endpoints could not be read, so this page cannot say whether a session would work. " + reasons.join(" "),
      paths,
    };
  }

  if (rpc?.tone === "nogo") {
    return {
      tone: "nogo",
      headline: "No. The chain RPC is not usable.",
      explanation: reasons.join(" "),
      paths,
    };
  }

  if (!anySession) {
    return {
      tone: "nogo",
      headline: "No. A buyer cannot run a session from public data right now.",
      explanation:
        (paths.chain ? "The chain is up, but " : "") +
        "there is no usable gateway catalog and no session offer with a venue. " +
        reasons.join(" "),
      paths,
    };
  }

  if (paths.directVerified && paths.gateway && (compat?.tone === "ok" || compat?.latestAdmits)) {
    return {
      tone: "ok",
      headline: "Yes. Both a gateway path and a verified direct venue are visible.",
      explanation: reasons.join(" "),
      paths,
    };
  }

  const bits = [];
  if (paths.gateway && !anyDirect) {
    bits.push("Gateway inference looks available, but a direct (agent-credited) session is likely to fail because no offer lists a venue.");
  } else if (paths.gateway && paths.directUnverified && !paths.directVerified) {
    bits.push("Gateway inference looks available. Direct offers list venues, but none are verified.");
  } else if (!paths.gateway && paths.directVerified) {
    bits.push("A verified direct venue is listed, but the gateway path is not healthy.");
  } else if (!paths.gateway && paths.directUnverified) {
    bits.push("The only direct venues are unverified, and the gateway path is not healthy.");
  } else if (paths.gateway && paths.directVerified) {
    bits.push("A gateway path and a verified direct venue are both visible.");
  }
  if (compat?.tone === "caution" || compat?.tone === "nogo") {
    bits.push(compat.summary);
  }
  if (!paths.faucet) {
    bits.push("The faucet is not fully open, so an unfunded wallet may still be stuck.");
  }

  return {
    tone: "caution",
    headline: paths.gateway && !anyDirect
      ? "Caution. Gateway looks up; direct sessions probably will not work."
      : "Caution. A path is visible, but it is not clean.",
    explanation: bits.concat(reasons).join(" "),
    paths,
  };
}

export function collectKnownEndpoints() {
  return KNOWN_PUBLIC_ENDPOINTS.slice();
}

import { FETCH_TIMEOUT_MS, URLS, sdkCompatUrl } from "./endpoints.js";

export async function getJson(url, { timeout = FETCH_TIMEOUT_MS, method = "GET", body, headers } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      body,
      signal: ctrl.signal,
      headers: {
        Accept: "application/json, text/plain, */*",
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    });
    const text = await res.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      json,
      text,
      url,
    };
  } catch (err) {
    const name = err && err.name;
    const message = name === "AbortError" ? "timeout" : (err && err.message) || String(err);
    const corsLikely = name === "TypeError" || /Failed to fetch|NetworkError|CORS|cross-origin/i.test(message);
    return {
      ok: false,
      status: 0,
      json: null,
      text: "",
      error: message,
      corsLikely,
      url,
    };
  } finally {
    clearTimeout(timer);
  }
}

function rpc(id, method, params = []) {
  return { id, jsonrpc: "2.0", method, params };
}

export async function fetchAll(get = getJson) {
  const [
    faucetHealth,
    faucetLimits,
    faucetChain,
    gatewayHealth,
    gatewayModels,
    explorerHealth,
    sessionOffers,
    rpcBatch,
    npmCli,
    npmSdk,
    npmClient,
    releases,
  ] = await Promise.all([
    get(URLS.faucetHealth),
    get(URLS.faucetLimits),
    get(URLS.faucetChain),
    get(URLS.gatewayHealth),
    get(URLS.gatewayModels),
    get(URLS.explorerHealth),
    get(URLS.sessionOffers),
    get(URLS.rpcHttp, {
      method: "POST",
      body: JSON.stringify([
        rpc(1, "state_getRuntimeVersion"),
        rpc(2, "system_chain"),
        rpc(3, "chain_getBlockHash", [0]),
        rpc(4, "chain_getHeader"),
      ]),
    }),
    get(URLS.npmCli),
    get(URLS.npmSdk),
    get(URLS.npmClient),
    get(URLS.releases),
  ]);

  const rpcItems = Array.isArray(rpcBatch.json) ? rpcBatch.json : [];
  const byId = new Map(rpcItems.map((item) => [item.id, item]));
  const wrap = (item) =>
    item
      ? { ok: !item.error, status: rpcBatch.status || 200, json: item, text: JSON.stringify(item) }
      : { ok: false, status: rpcBatch.status || 0, json: null, text: rpcBatch.text || "", error: rpcBatch.error, corsLikely: rpcBatch.corsLikely };

  const npmLatest = {
    "@flop-labs/cli": npmCli.json?.version || null,
    "@flop-labs/sdk": npmSdk.json?.version || null,
    "@flop-labs/client": npmClient.json?.version || null,
  };

  const docsSdk = "0.7.1";
  const latestSdk = npmLatest["@flop-labs/sdk"];
  const compatUrls = [sdkCompatUrl(docsSdk), latestSdk && latestSdk !== docsSdk ? sdkCompatUrl(latestSdk) : null];
  const [docsCompatText, latestCompatText] = await Promise.all([
    get(compatUrls[0]).then((r) => r.text || r.error || ""),
    compatUrls[1] ? get(compatUrls[1]).then((r) => r.text || r.error || "") : Promise.resolve(""),
  ]);

  return {
    fetchedAt: new Date().toISOString(),
    faucetHealth,
    faucetLimits,
    faucetChain,
    gatewayHealth,
    gatewayModels,
    explorerHealth,
    sessionOffers,
    runtimeResult: wrap(byId.get(1)) ,
    chainResult: wrap(byId.get(2)),
    genesisResult: wrap(byId.get(3)),
    headerResult: wrap(byId.get(4)),
    rpcBatch,
    npmCli,
    npmSdk,
    npmClient,
    npmLatest,
    releases,
    docsCompatText,
    latestCompatText,
    latestSdkVersion: latestSdk,
    docsSdkVersion: docsSdk,
  };
}

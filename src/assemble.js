import { DOCS_PIN } from "./endpoints.js";
import {
  interpretCompat,
  interpretExplorer,
  interpretFaucet,
  interpretGateway,
  interpretOffers,
  interpretRpc,
  interpretVerdict,
  modelMapFromCatalog,
  parseSupportedSpecVersions,
} from "./interpret.js";

export function assemble(raw) {
  const faucet = interpretFaucet({ healthResult: raw.faucetHealth, limitsResult: raw.faucetLimits });
  const gateway = interpretGateway({ healthResult: raw.gatewayHealth, modelsResult: raw.gatewayModels });
  const explorer = interpretExplorer({ healthResult: raw.explorerHealth });
  const rpc = interpretRpc({
    runtimeResult: raw.runtimeResult,
    chainResult: raw.chainResult,
    genesisResult: raw.genesisResult,
    headerResult: raw.headerResult,
  });
  const catalog = modelMapFromCatalog(raw.gatewayModels?.json);
  const offers = interpretOffers({
    offersResult: raw.sessionOffers,
    catalog,
    chainHead: rpc.blockNumber ?? explorer.indexedHead ?? null,
  });
  const compat = interpretCompat({
    rpc,
    docsPin: DOCS_PIN,
    npmLatest: raw.npmLatest,
    sdkDocsCompat: parseSupportedSpecVersions(raw.docsCompatText),
    sdkLatestCompat: parseSupportedSpecVersions(raw.latestCompatText || raw.docsCompatText),
    releasesResult: raw.releases,
  });
  const verdict = interpretVerdict({ faucet, gateway, explorer, rpc, offers, compat });
  return { fetchedAt: raw.fetchedAt, verdict, faucet, gateway, explorer, rpc, offers, compat };
}

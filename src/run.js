#!/usr/bin/env node
// Read-only CLI preflight. Never signs, claims, or opens a session.

import { assemble } from "./assemble.js";
import { fetchAll } from "./fetch.js";

const jsonFlag = process.argv.includes("--json");
const raw = await fetchAll();
const report = assemble(raw);

if (jsonFlag) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const v = report.verdict;
  console.log(`FLOP Preflight  ${report.fetchedAt}`);
  console.log(`${v.tone.toUpperCase()}: ${v.headline}`);
  console.log(v.explanation);
  console.log("");
  for (const part of [report.faucet, report.gateway, report.explorer, report.rpc, report.offers, report.compat]) {
    console.log(`- ${part.id}: ${part.label} — ${part.summary}`);
  }
}

const code = { ok: 0, caution: 1, nogo: 2, unknown: 3 }[report.verdict.tone] ?? 3;
process.exit(code);

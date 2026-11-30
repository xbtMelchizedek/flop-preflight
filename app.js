// Browser UI for FLOP Preflight. All untrusted text goes through textContent.

import { REFRESH_MS } from "./src/endpoints.js";
import { assemble } from "./src/assemble.js";
import { fetchAll } from "./src/fetch.js";
import { shortAddr } from "./src/interpret.js";

const $ = (id) => document.getElementById(id);

const TONE_WORD = { ok: "Go", caution: "Caution", nogo: "No-go", unknown: "Unknown" };

let nextAt = 0;
let timer = null;
let tick = null;

function setText(el, value) {
  el.textContent = value == null ? "" : String(value);
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "href") node.setAttribute("href", String(v));
      else if (k === "title") node.title = String(v);
      else if (k === "rel") node.rel = String(v);
      else if (k === "target") node.target = String(v);
      else if (k.startsWith("aria-")) node.setAttribute(k, String(v));
      else if (k === "text") node.textContent = String(v);
    }
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function toneClass(tone) {
  return ["ok", "caution", "nogo", "unknown"].includes(tone) ? tone : "unknown";
}

function keptVerdictClasses(box) {
  return ["reveal", "is-in", "is-stuck"].filter((c) => box.classList.contains(c));
}

function formatChecked(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const utc = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(d);
  const cst = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(d);
  return `${cst} CST · ${utc} UTC`;
}

function renderFacts(facts) {
  if (!facts?.length) return null;
  const dl = el("dl", { class: "facts" });
  for (const fact of facts) {
    dl.append(el("dt", { text: fact.k }), el("dd", { text: fact.v }));
  }
  return dl;
}

function lightCard(part) {
  const tone = toneClass(part.tone);
  const card = el("div", { class: "card", id: `card-${part.id}` });
  const head = el(
    "div",
    { class: "card-head" },
    el("h3", { text: titleFor(part.id) }),
    el("span", { class: `light ${tone}` }, el("span", { class: "dot" }), el("span", { text: part.label })),
  );
  card.append(head, el("p", { class: "summary", text: part.summary }));
  const facts = renderFacts(part.facts);
  if (facts) card.append(facts);
  return card;
}

function titleFor(id) {
  return {
    faucet: "Faucet",
    gateway: "Gateway",
    explorer: "Explorer",
    rpc: "RPC / runtime",
    offers: "Offers",
    compat: "Compatibility",
  }[id] || id;
}

function renderVerdict(report) {
  const box = $("verdict");
  const tone = toneClass(report.verdict.tone);
  box.className = ["verdict", tone, ...keptVerdictClasses(box)].join(" ");
  setText($("verdictTone"), TONE_WORD[tone] || "Unknown");
  setText($("verdictHeadline"), report.verdict.headline);
  setText($("verdictBody"), report.verdict.explanation);
  const paths = $("paths");
  paths.replaceChildren();
  const p = report.verdict.paths || {};
  const pills = [
    ["Chain RPC", p.chain ? "ok" : "nogo"],
    ["Gateway catalog", p.gateway ? "ok" : "nogo"],
    ["Direct verified venue", p.directVerified ? "ok" : p.directUnverified ? "caution" : "nogo"],
    ["Faucet", p.faucet ? "ok" : report.faucet.tone === "unknown" ? "unknown" : "nogo"],
  ];
  for (const [label, t] of pills) {
    paths.append(el("span", { class: `pill ${t}`, text: `${label}: ${t === "ok" ? "yes" : t === "caution" ? "unverified" : t === "unknown" ? "unread" : "no"}` }));
  }
}

function renderLights(report) {
  const grid = $("lights");
  grid.replaceChildren(
    lightCard(report.faucet),
    lightCard(report.gateway),
    lightCard(report.explorer),
    lightCard(report.rpc),
    lightCard(report.compat),
  );
}

function linkOrText(href, label) {
  if (!href) return document.createTextNode(label || "—");
  const a = el("a", { href, rel: "noopener noreferrer", target: "_blank", text: label || href });
  return a;
}

function renderOffers(report) {
  const tone = toneClass(report.offers.tone);
  const light = $("offersLight");
  light.className = `light ${tone}`;
  light.replaceChildren(el("span", { class: "dot" }), el("span", { text: report.offers.label }));
  setText($("offersSummary"), report.offers.summary);

  const wrap = $("offersTable");
  wrap.replaceChildren();
  const rows = report.offers.rows || [];
  if (!rows.length) {
    wrap.append(
      el(
        "div",
        { class: "empty-state" },
        el("div", { class: "empty-state-icon", "aria-hidden": "true" }),
        el(
          "div",
          { class: "empty-state-copy" },
          el("h3", { text: "No offer rows to list" }),
          el("p", { text: report.offers.summary || "The explorer returned no session offers." }),
        ),
      ),
    );
    return;
  }
  const table = el("table");
  const thead = el("thead");
  const trh = el("tr");
  for (const h of ["Miner", "Model", "Venue", "Known endpoint", "Escrow", "Expiry", "Settled / failed acks"]) {
    trh.append(el("th", { text: h }));
  }
  thead.append(trh);
  const tbody = el("tbody");
  for (const row of rows) {
    const tr = el("tr");
    const miner = el("td", { class: "mono", title: row.miner || "" }, row.miner ? shortAddr(row.miner) : "—");
    const model = el("td", { text: row.modelName || (row.modelHash ? shortAddr(row.modelHash, 10, 6) : "—") });
    if (row.modelHash) model.title = row.modelHash;
    const venue = el("td");
    venue.append(el("span", { class: `flag ${row.venueFlag}`, text: row.venueFlag }));
    if (row.venue) {
      venue.append(document.createTextNode(" "));
      venue.append(linkOrText(row.venue, row.venue));
    }
    const known = el("td");
    if (row.knownEndpoint) {
      known.append(linkOrText(row.knownEndpoint, row.knownEndpoint.replace(/^https?:\/\//, "")));
      if (row.knownSource) {
        known.append(document.createTextNode(" · "));
        known.append(linkOrText(row.knownSource, "source"));
      }
    } else {
      known.append(document.createTextNode("—"));
    }
    const escrow = el("td", { class: "mono", text: row.minEscrowFlop ?? row.minEscrow ?? "—" });
    let expiry = "—";
    if (row.expiryBlock != null) {
      expiry = `block ${row.expiryBlock.toLocaleString("en-US")}`;
      if (row.expiresInBlocks != null) expiry += ` (${row.expiresInBlocks >= 0 ? `in ${row.expiresInBlocks}` : `${-row.expiresInBlocks} ago`})`;
    }
    const expiryTd = el("td", { class: "mono", text: expiry });
    const rel = el(
      "td",
      { class: "mono", text: `${row.settledCount ?? "—"} / ${row.lastFailedAcks ?? "—"}` },
    );
    tr.append(miner, model, venue, known, escrow, expiryTd, rel);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
}

function render(report) {
  setText($("clock"), formatChecked(report.fetchedAt));
  renderVerdict(report);
  renderLights(report);
  renderOffers(report);
}

function renderError(err) {
  setText($("verdictTone"), "Unknown");
  setText($("verdictHeadline"), "The page failed before a verdict could be assembled.");
  setText($("verdictBody"), err && err.message ? err.message : String(err));
  const box = $("verdict");
  box.className = ["verdict", "unknown", ...keptVerdictClasses(box)].join(" ");
}

async function refresh() {
  try {
    const raw = await fetchAll();
    const report = assemble(raw);
    render(report);
  } catch (err) {
    renderError(err);
  } finally {
    nextAt = Date.now() + REFRESH_MS;
  }
}

function updateCountdown() {
  const remain = Math.max(0, nextAt - Date.now());
  const secs = Math.ceil(remain / 1000);
  setText($("countdown"), nextAt ? `refresh in ${secs}s` : "refreshing…");
  const fill = $("refreshFill");
  const pct = nextAt ? Math.max(0, Math.min(100, ((REFRESH_MS - remain) / REFRESH_MS) * 100)) : 0;
  fill.style.width = `${pct}%`;
}

function schedule() {
  clearInterval(timer);
  clearInterval(tick);
  const loop = async () => {
    if (document.hidden) return;
    await refresh();
  };
  timer = setInterval(loop, REFRESH_MS);
  tick = setInterval(updateCountdown, 500);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() >= nextAt) refresh();
  });
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

function setupMotion() {
  const verdict = $("verdict");
  const sentinel = $("verdictSentinel");
  if (verdict && sentinel && "IntersectionObserver" in window) {
    const sticky = new IntersectionObserver(
      ([entry]) => verdict.classList.toggle("is-stuck", Boolean(entry) && !entry.isIntersecting),
      { threshold: 1 },
    );
    sticky.observe(sentinel);
  }

  const nodes = document.querySelectorAll(".reveal");
  const show = () => {
    for (const node of nodes) node.classList.add("is-in");
  };
  if (prefersReducedMotion() || !document.documentElement.classList.contains("js-motion")) {
    show();
    return;
  }
  if (!("IntersectionObserver" in window)) {
    show();
    return;
  }
  const io = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          obs.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
  );
  for (const node of nodes) io.observe(node);
  // Never leave content hidden if a section never intersects.
  setTimeout(show, 1000);
}

setupMotion();
await refresh();
schedule();

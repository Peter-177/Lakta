// How fast the pages load on a mid-range phone over slow 4G (the profile PageSpeed Insights
// uses for its lab test). Each run starts with an empty cache; the figure shown is the median.
//
//   node scripts/measure-speed.mjs                          the live site: /ar and /ar/book, 5 runs each
//   node scripts/measure-speed.mjs --runs 9 --out out.json  more runs, and keep every figure
//   node scripts/measure-speed.mjs http://localhost:8787 --pages ar,ar/book,en
//   node scripts/measure-speed.mjs --waterfall              also list every file in the order it loaded
//   node scripts/measure-speed.mjs --block "*.woff2*"       what the page would do without those files
//
// Read only: it opens pages and taps the menu button. It signs in nowhere and sends nothing.
import { writeFileSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};

const base = (
  argv[0]?.startsWith("http")
    ? argv[0]
    : "https://lakta.peterboshra133.workers.dev"
).replace(/\/$/, "");
const runs = Number(option("runs", 5));
// Written without the leading slash, so Git Bash does not turn them into Windows paths.
const paths = option("pages", "ar,ar/book")
  .split(",")
  .map((page) => `/${page.replace(/^\/+/, "")}`);
const outFile = option("out");
const blocked = option("block")?.split(",") ?? [];
const PHONE = {
  latencyMs: 150,
  downloadBps: 1_600_000,
  uploadBps: 750_000,
  cpuSlowdown: 4,
};

async function loadOnce(browser, path) {
  const context = await browser.newContext({ ...devices["Pixel 5"] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  if (blocked.length)
    await cdp.send("Network.setBlockedURLs", { urls: blocked });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: PHONE.latencyMs,
    downloadThroughput: PHONE.downloadBps / 8,
    uploadThroughput: PHONE.uploadBps / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpuSlowdown });

  const files = new Map();
  let start;
  cdp.on("Network.requestWillBeSent", (e) => {
    start ??= e.timestamp;
    files.set(e.requestId, {
      url: e.request.url,
      type: e.type,
      priority: e.request.initialPriority,
      from: Math.round((e.timestamp - start) * 1000),
    });
  });
  cdp.on("Network.resourceChangedPriority", (e) => {
    const file = files.get(e.requestId);
    if (file) file.priority = e.newPriority;
  });
  cdp.on("Network.loadingFinished", (e) => {
    const file = files.get(e.requestId);
    if (!file) return;
    file.to = Math.round((e.timestamp - start) * 1000);
    file.bytes = e.encodedDataLength;
  });

  await page.addInitScript(() => {
    const seen = (window.__speed = {
      lcp: 0,
      lcpElement: "",
      cls: 0,
      slowestTap: 0,
    });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        seen.lcp = entry.startTime;
        const what = entry.url
          ? decodeURIComponent(entry.url).split("/").pop()
          : (entry.element?.textContent ?? "").trim().slice(0, 30);
        seen.lcpElement = `${entry.element?.tagName ?? "?"} ${what}`;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (!entry.hadRecentInput) seen.cls += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        seen.slowestTap = Math.max(seen.slowestTap, entry.duration);
    }).observe({ type: "event", durationThreshold: 16, buffered: true });
  });

  await page.goto(base + path, { waitUntil: "load", timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 120_000 });
  await page.waitForTimeout(500);

  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      serverFirstByte: Math.round(nav.responseStart),
      htmlComplete: Math.round(nav.responseEnd),
      firstPaint: Math.round(
        performance.getEntriesByName("first-contentful-paint")[0]?.startTime ??
          0,
      ),
      lcp: Math.round(window.__speed.lcp),
      lcpElement: window.__speed.lcpElement,
      cls: Number(window.__speed.cls.toFixed(3)),
    };
  });

  // One tap, to see how long the page takes to answer. A stand-in for INP, which only real
  // visitors can give. Under 16 ms the browser reports nothing, so 0 means "under 16".
  let tap = null;
  const menu = page.getByRole("button", { name: /القائمة|menu/i }).first();
  if (await menu.isVisible()) {
    await menu.tap();
    await page.waitForTimeout(800);
    tap = await page.evaluate(() => Math.round(window.__speed.slowestTap));
  }
  await context.close();

  const kb = {};
  for (const file of files.values()) {
    const type = ["Document", "Stylesheet", "Script", "Font", "Image"].includes(
      file.type,
    )
      ? file.type
      : "Other";
    kb[type] = (kb[type] ?? 0) + (file.bytes ?? 0) / 1024;
  }
  for (const type of Object.keys(kb)) kb[type] = Math.round(kb[type]);

  return {
    ...timing,
    tap,
    kb,
    totalKb: Object.values(kb).reduce((a, b) => a + b, 0),
    files: [...files.values()],
  };
}

const median = (values) => {
  const sorted = values
    .filter((v) => v !== null && v !== undefined)
    .sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

const browser = await chromium.launch({
  args: process.env.CHROME_ARGS?.split(" ") ?? [],
});
const report = {
  base,
  takenAt: new Date().toISOString(),
  phone: PHONE,
  runs,
  blocked,
  pages: {},
};

for (const path of paths) {
  const results = [];
  for (let i = 0; i < runs; i++) results.push(await loadOnce(browser, path));

  const of = (key) => median(results.map((r) => r[key]));
  const type = (name) => median(results.map((r) => r.kb[name] ?? 0));
  const summary = {
    lcp: of("lcp"),
    firstPaint: of("firstPaint"),
    serverFirstByte: of("serverFirstByte"),
    htmlComplete: of("htmlComplete"),
    cls: of("cls"),
    tap: of("tap"),
    totalKb: of("totalKb"),
    fontsKb: type("Font"),
    scriptsKb: type("Script"),
    imagesKb: type("Image"),
    htmlKb: type("Document"),
    cssKb: type("Stylesheet"),
  };
  // The run in the middle stands for the page when single files are listed.
  const middle = [...results].sort((a, b) => a.lcp - b.lcp)[
    Math.floor(results.length / 2)
  ];
  report.pages[path] = {
    median: summary,
    lcpElement: middle.lcpElement,
    lcpOfEachRun: results.map((r) => r.lcp),
    filesOfMiddleRun: middle.files,
  };

  console.log(`\n${path}  (median of ${runs})`);
  console.log(
    `  largest paint (LCP)  ${summary.lcp} ms   ${middle.lcpElement}`,
  );
  console.log(`  each run             ${results.map((r) => r.lcp).join(", ")}`);
  console.log(`  first paint          ${summary.firstPaint} ms`);
  console.log(
    `  server first byte    ${summary.serverFirstByte} ms, whole page ${summary.htmlComplete} ms`,
  );
  console.log(`  layout shift (CLS)   ${summary.cls}`);
  console.log(
    `  tap answered in      ${summary.tap === 0 ? "under 16" : summary.tap} ms`,
  );
  console.log(
    `  downloaded           ${summary.totalKb} KB: fonts ${summary.fontsKb}, scripts ${summary.scriptsKb}, ` +
      `images ${summary.imagesKb}, html ${summary.htmlKb}, css ${summary.cssKb}`,
  );

  if (argv.includes("--waterfall")) {
    console.log("  from    to     KB   priority  type        file");
    for (const file of [...middle.files].sort((a, b) => a.from - b.from)) {
      const name = decodeURIComponent(file.url.replace(base, "")).slice(0, 70);
      console.log(
        `  ${String(file.from).padStart(5)} ${String(file.to ?? "-").padStart(5)} ` +
          `${String(Math.round((file.bytes ?? 0) / 1024)).padStart(5)}   ${String(file.priority).padEnd(8)}  ` +
          `${String(file.type).padEnd(10)}  ${name}`,
      );
    }
  }
}

await browser.close();
if (outFile) writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);

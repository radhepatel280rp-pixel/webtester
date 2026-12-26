const fs = require("fs");
const path = require("path");

const rounds = 20;               // Times to test each URL per cycle
const delayMs = 500;             // Pause between requests (ms)
const cycleDelayMs = 500;        // Pause between full cycles (ms)
const timeoutMs = 3000;          // Request timeout (ms)
const maxRuntimeMinutes = 330;   // Exit cleanly at 5.5 hours (before GitHub's 6h hard kill); set to 0 for infinite

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadUrls() {
  const filePath = path.join(__dirname, "urls.txt");
  if (!fs.existsSync(filePath)) {
    console.error("Error: urls.txt not found in the repository root.");
    process.exit(1);
  }

  return fs
    .readFileSync(filePath, "utf-8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

async function timeOnce(url) {
  const start = performance.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const target = `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
    const res = await fetch(target, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const elapsed = performance.now() - start;

    if (!res.ok) {
      return { ok: false, ms: elapsed, reason: `HTTP ${res.status}` };
    }
    return { ok: true, ms: elapsed };
  } catch (e) {
    clearTimeout(timeoutId);
    const elapsed = performance.now() - start;
    const reason =
      e.name === "AbortError"
        ? `timeout after ${timeoutMs}ms`
        : e.message || "network error";
    return { ok: false, ms: elapsed, reason };
  }
}

(async () => {
  const urls = loadUrls();

  if (!urls.length) {
    console.error("Error: urls.txt is empty. Add at least one URL.");
    process.exit(1);
  }

  const startTime = Date.now();
  const maxRuntimeMs = maxRuntimeMinutes * 60 * 1000;
  let cycle = 0;

  while (true) {
    cycle++;
    console.log(`\n=== Cycle ${cycle} ===`);

    for (const url of urls) {
      // Stop cleanly if approaching GitHub Actions' 6-hour limit
      if (maxRuntimeMs > 0 && Date.now() - startTime >= maxRuntimeMs) {
        console.log(`\nReached ${maxRuntimeMinutes} minute runtime limit. Stopping cleanly.`);
        process.exit(0);
      }

      const times = [];
      let okCount = 0;
      let failCount = 0;
      const failReasons = {};

      console.log(`Testing ${url}`);
      for (let i = 1; i <= rounds; i++) {
        const result = await timeOnce(url);
        if (result.ok) {
          okCount++;
          times.push(result.ms);
          console.log(`  Run ${i}: OK (${result.ms.toFixed(0)} ms)`);
        } else {
          failCount++;
          failReasons[result.reason] = (failReasons[result.reason] || 0) + 1;
          console.log(
            `  Run ${i}: FAILED (${result.reason}) after ${result.ms.toFixed(0)} ms`
          );
        }
        await sleep(delayMs);
      }

      console.log(`  -- Summary for ${url} --`);
      console.log(`  OK: ${okCount} | Failed: ${failCount}`);
      if (failCount > 0) {
        const reasonStr = Object.entries(failReasons)
          .map(([k, v]) => `${k}: ${v}`)
          .join(", ");
        console.log(`  Reasons: ${reasonStr}`);
      }
      if (times.length) {
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        console.log(
          `  Avg: ${avg.toFixed(0)} ms | Min: ${Math.min(...times).toFixed(0)} ms | Max: ${Math.max(...times).toFixed(0)} ms`
        );
      }
    }

    await sleep(cycleDelayMs);
  }
})();

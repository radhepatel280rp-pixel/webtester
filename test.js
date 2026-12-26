const fs = require("fs");
const path = require("path");

const rounds = 5;                // Lowered from 20 to avoid triggering rate limits
const delayMs = 1000;            // Raised to 3 seconds between requests
const cycleDelayMs = 4000;      // 10-second pause between full cycles
const timeoutMs = 1000;          // 5-second timeout
const rateLimitPauseMs = 5000;  // Pause 30 seconds if HTTP 429 occurs
const maxRuntimeMinutes = 330;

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
    // Removed ?t=Date.now() so CDNs don't flag this as a cache-busting attack
    const res = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    clearTimeout(timeoutId);
    const elapsed = performance.now() - start;

    if (res.status === 429) {
      const retryAfter = res.headers.get("retry-after");
      const waitMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : rateLimitPauseMs;
      return { ok: false, ms: elapsed, reason: "HTTP 429 (Rate Limited)", retryMs: waitMs };
    }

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

          // Back off immediately if the server sends HTTP 429
          if (result.retryMs) {
            console.log(`  Rate limited! Cooling down for ${result.retryMs / 1000}s...`);
            await sleep(result.retryMs);
            break; // Skip remaining rounds for this URL in the current cycle
          }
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

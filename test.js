const fs = require("fs");
const path = require("path");

const urls = fs.readFileSync(path.join(__dirname, "urls.txt"), "utf8")
  .split("\n")
  .map(line => line.trim())
  .filter(line => line && !line.startsWith("#"));

const rounds = 10;
const delayMs = 1000;
const cycleDelayMs = 1000;
const maxCycles = Infinity;
const timeoutMs = 1000;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function timeOnce(url) {
  const start = performance.now();
  const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs)
  });
  await res.arrayBuffer();
  return { ms: performance.now() - start, status: res.status, ok: res.ok };
}

async function testUrl(url) {
  const times = [];
  console.log("Testing " + url);

  for (let i = 1; i <= rounds; i++) {
    try {
      const { ms, status, ok } = await timeOnce(url);
      times.push(ms);
      if (!ok) process.exitCode = 1;
      console.log("  Run " + i + ": " + ms.toFixed(0) + " ms (status " + status + ")");
    } catch (e) {
      process.exitCode = 1;
      console.log("  Run " + i + ": failed - " + e.message);
    }
    await sleep(delayMs);
  }

  if (times.length) {
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    console.log("  Avg " + avg.toFixed(0) + " ms | Min " +
      Math.min(...times).toFixed(0) + " | Max " +
      Math.max(...times).toFixed(0) + "\n");
  }
}

(async () => {
  if (!urls.length) {
    console.log("urls.txt is empty");
    process.exitCode = 1;
    return;
  }

  for (let cycle = 1; cycle <= maxCycles; cycle++) {
    console.log("=== Cycle " + cycle + " ===");
    for (const url of urls) {
      await testUrl(url);
    }
    await sleep(cycleDelayMs);
  }
})();

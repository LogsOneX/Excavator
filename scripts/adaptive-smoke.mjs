import { chromium } from "playwright";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const requested = process.argv.find((argument) =>
  argument.startsWith("--scenario="),
);
const scenarios = requested
  ? requested.split("=")[1].split(",")
  : ["tiny", "large", "delayed", "replacement"];
const allowed = new Set(["tiny", "large", "delayed", "replacement"]);
assert.ok(
  scenarios.length && scenarios.every((name) => allowed.has(name)),
  "Known scenario required",
);
const extensionPath = resolve("dist/chrome-brave");
const fixture = await readFile("tests/fixtures/adaptive-members.html", "utf8");
const manifest = JSON.parse(
  await readFile(join(extensionPath, "manifest.json"), "utf8"),
);

for (const scenario of scenarios) {
  const profile = await mkdtemp(join(tmpdir(), "anggota-adaptive-"));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.BROWSER_PATH || "/usr/bin/brave-browser",
    headless: true,
    viewport:
      scenario === "tiny"
        ? { width: 900, height: 520 }
        : { width: 1440, height: 1024 },
    args: [
      "--no-sandbox",
      "--enable-unsafe-extension-debugging",
      "--disable-extensions-except=" + extensionPath,
      "--load-extension=" + extensionPath,
    ],
  });
  const errors = [];
  context.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  try {
    await context.route("https://web.whatsapp.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: fixture }),
    );
    const page = context.pages()[0];
    await page.goto("https://web.whatsapp.com/?scenario=" + scenario);
    const browserCDP = await context.browser().newBrowserCDPSession();
    const { extensions } = await browserCDP.send("Extensions.getExtensions");
    const extension = extensions.find((item) => item.path === extensionPath);
    assert.ok(extension?.enabled, "Extension installed and enabled");
    const { targetInfos } = await browserCDP.send("Target.getTargets", {
      filter: [{ type: "tab", exclude: false }],
    });
    const targetInfo = targetInfos.find((target) =>
      target.url.startsWith("https://web.whatsapp.com/"),
    );
    await browserCDP.send("Extensions.triggerAction", {
      id: extension.id,
      targetId: targetInfo.targetId,
    });
    let popup;
    for (let attempt = 0; attempt < 50; attempt++) {
      const { targetInfos: targets } = await browserCDP.send(
        "Target.getTargets",
        { filter: [{}] },
      );
      popup = targets.find(
        (target) =>
          target.type === "page" &&
          target.url.startsWith("chrome-extension://" + extension.id),
      );
      if (popup) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(popup, "Real action popup opened");
    const { sessionId } = await browserCDP.send("Target.attachToTarget", {
      targetId: popup.targetId,
      flatten: false,
    });
    let nextId = 0;
    const pending = new Map();
    browserCDP.on("Target.receivedMessageFromTarget", (event) => {
      if (event.sessionId !== sessionId) return;
      const message = JSON.parse(event.message);
      if (message.method === "Runtime.exceptionThrown")
        errors.push(message.params.exceptionDetails.text);
      const handler = pending.get(message.id);
      if (!handler) return;
      pending.delete(message.id);
      message.error
        ? handler.reject(new Error(message.error.message))
        : handler.resolve(message.result);
    });
    function command(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        browserCDP
          .send("Target.sendMessageToTarget", {
            sessionId,
            message: JSON.stringify({ id, method, params }),
          })
          .catch(reject);
      });
    }
    await command("Runtime.enable");
    async function evaluate(expression) {
      const result = await command("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (result.exceptionDetails)
        throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    }
    async function waitFor(expression, timeout = 20000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await evaluate(expression)) return;
        await new Promise((resolve) => setTimeout(resolve, 125));
      }
      throw new Error(
        scenario +
          " timed out; " +
          (await evaluate(
            'JSON.stringify({status:document.querySelector("#statusBadge")?.dataset.status, count:document.querySelector("#resultCount")?.textContent, notice:document.querySelector("#notice")?.textContent})',
          )),
      );
    }
    await waitFor(
      'Boolean(document.querySelector("#startButton") && !document.querySelector("#startButton").disabled)',
    );
    assert.ok(
      await evaluate(
        'document.querySelector(".local-badge").textContent.includes(' +
          JSON.stringify("v" + manifest.version) +
          ")",
      ),
    );
    await evaluate('document.querySelector("#startButton").click()');
    await waitFor(
      '["complete","partial","error"].includes(document.querySelector("#statusBadge").dataset.status)',
      150000,
    );
    const actual = await evaluate(
      '({status:document.querySelector("#statusBadge").dataset.status, count:document.querySelector("#resultCount").textContent, rows:[...document.querySelectorAll("#resultRows tr")].map(row=>row.textContent), admins:document.querySelectorAll("#resultRows .admin-role").length, notice:document.querySelector("#notice").textContent})',
    );
    const metrics = await page.evaluate(() => window.__adaptiveMetrics);
    assert.equal(
      actual.status,
      "complete",
      JSON.stringify({ actual, metrics }),
    );
    assert.equal(actual.count, "36/36", "Every unique participant exported");
    assert.equal(
      actual.rows.length,
      36,
      "Repeated virtual positions do not create duplicates",
    );
    assert.equal(
      actual.admins,
      6,
      "Admin roles remain attached to the right phone",
    );
    assert.ok(actual.rows.some((row) => row.includes("+6287190000001")));
    assert.ok(actual.rows.some((row) => row.includes("+6287190000036")));
    assert.ok(
      !actual.rows.some(
        (row) => row.includes("6287777777777") || row.includes("6289999999999"),
      ),
      "About/chat numbers excluded",
    );
    assert.equal(
      metrics.decoyScrollEvents,
      0,
      "Nested and unrelated scrollers untouched",
    );
    assert.ok(metrics.scrollEvents > 0, "Actual participant list was scrolled");
    if (scenario === "delayed")
      assert.ok(metrics.delayedRenders > 2, "Delayed list updates awaited");
    if (scenario === "replacement")
      assert.equal(
        metrics.replacements,
        1,
        "Scroll container replaced during scan",
      );
    await evaluate(
      'window.__lastBlob=null; URL.createObjectURL=blob=>{window.__lastBlob=blob; return "blob:adaptive"}; document.querySelector("#csvButton").click()',
    );
    const csv = await evaluate("window.__lastBlob.text()");
    assert.equal(
      csv.trim().split("\r\n").length,
      37,
      "CSV includes all unique rows",
    );
    assert.ok(csv.includes("+6287190000036"));
    assert.deepEqual(errors, [], "Browser and popup runtime errors");
    console.log(
      JSON.stringify({
        scenario,
        version: manifest.version,
        participants: actual.rows.length,
        admins: actual.admins,
        physicalPositions: metrics.renderedPositions.length,
        ...metrics,
        renderedPositions: undefined,
      }),
    );
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}

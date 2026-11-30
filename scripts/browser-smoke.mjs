import { chromium } from "playwright";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const executablePath = process.env.BROWSER_PATH || "/usr/bin/brave-browser";
const memberArgument = process.argv.find((argument) =>
  argument.startsWith("--members="),
);
const virtualCount = memberArgument
  ? Number(memberArgument.split("=")[1])
  : process.argv.includes("--75")
    ? 75
    : 0;
if (virtualCount && (!Number.isInteger(virtualCount) || virtualCount < 4))
  throw new Error("Expected --members=integer with at least four members");
const preview = process.argv.includes("--preview");
const diagnosedLayout = process.argv.includes("--diagnosed-layout");
const unlabelled = process.argv.includes("--unlabelled");
const stuck = process.argv.includes("--stuck-expansion");
const outerInfo = process.argv.includes("--outer-info");
const accountSwitch = process.argv.includes("--account-switch");
const exportCount = stuck ? 5 : virtualCount;
const expectedAdminCount = stuck
  ? 3
  : Math.ceil(virtualCount / 15) +
    (accountSwitch ? 3 : diagnosedLayout ? 2 : 0);
const numberPrefix = accountSwitch ? "+628210000" : "+628120000";
const screenshotPrefix = virtualCount
  ? "popup" +
    virtualCount +
    (preview ? "-preview" : "") +
    (diagnosedLayout ? "-diagnosis" : "") +
    (unlabelled ? "-unlabelled" : "") +
    (outerInfo ? "-outer-info" : "") +
    (accountSwitch ? "-account-switch" : "") +
    (stuck ? "-stuck" : "")
  : "popup";
const profile = await mkdtemp(join(tmpdir(), "anggota-browser-"));
const extensionPath = resolve("dist/chrome-brave");
const manifestVersion = JSON.parse(
  await readFile(join(extensionPath, "manifest.json"), "utf8"),
).version;
const context = await chromium.launchPersistentContext(profile, {
  executablePath,
  headless: true,
  acceptDownloads: true,
  viewport: { width: 1280, height: 900 },
  screen: { width: 1440, height: 1080 },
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
  const browserCDP = await context.browser().newBrowserCDPSession();
  const installed = await browserCDP.send("Extensions.getExtensions");
  const extension = installed.extensions.find(
    (item) => item.path === extensionPath,
  );
  assert.ok(extension?.enabled, "Extension installed and enabled");
  const fixture = await readFile(
    virtualCount
      ? "tests/fixtures/virtual-members.html"
      : "tests/fixtures/whatsapp.html",
    "utf8",
  );
  await context.route("https://web.whatsapp.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: fixture }),
  );
  if (virtualCount)
    await context.addInitScript(
      ({
        count,
        preview,
        diagnosedLayout,
        unlabelled,
        stuck,
        outerInfo,
        accountSwitch,
      }) => {
        window.__fixtureMemberCount = count;
        window.__fixturePreview = preview;
        window.__fixtureDiagnosedLayout = diagnosedLayout;
        window.__fixtureUnlabelled = unlabelled;
        window.__fixtureStuck = stuck;
        window.__fixtureOuterInfo = outerInfo;
        window.__fixtureAccountSwitch = accountSwitch;
      },
      {
        count: virtualCount,
        preview,
        diagnosedLayout,
        unlabelled,
        stuck,
        outerInfo,
        accountSwitch,
      },
    );
  const page = context.pages()[0];
  await page.goto("https://web.whatsapp.com/");
  const { targetInfos } = await browserCDP.send("Target.getTargets", {
    filter: [{ type: "tab", exclude: false }],
  });
  const targetInfo = targetInfos.find(
    (target) => target.url === "https://web.whatsapp.com/",
  );
  await browserCDP.send("Extensions.triggerAction", {
    id: extension.id,
    targetId: targetInfo.targetId,
  });
  let popupTarget;
  for (let attempt = 0; attempt < 50; attempt++) {
    const targets = await browserCDP.send("Target.getTargets", {
      filter: [{}],
    });
    popupTarget = targets.targetInfos.find(
      (target) =>
        target.type === "page" &&
        target.url.startsWith("chrome-extension://" + extension.id),
    );
    if (popupTarget) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(popupTarget, "Real action popup opened");
  const { sessionId } = await browserCDP.send("Target.attachToTarget", {
    targetId: popupTarget.targetId,
    flatten: false,
  });
  let requestId = 0;
  const pending = new Map();
  browserCDP.on("Target.receivedMessageFromTarget", (event) => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message);
    if (message.method === "Runtime.exceptionThrown")
      errors.push(message.params.exceptionDetails.text);
    const handler = pending.get(message.id);
    if (handler) {
      pending.delete(message.id);
      message.error
        ? handler.reject(new Error(message.error.message))
        : handler.resolve(message.result);
    }
  });
  function command(method, params = {}) {
    const id = ++requestId;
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
  async function waitFor(expression, timeout = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(expression)) return;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(
      "Timed out waiting: " +
        expression +
        "; notice=" +
        (await evaluate('document.querySelector("#notice")?.textContent')),
    );
  }
  const click = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const fill = (selector, value) =>
    evaluate(
      `(() => {const node=document.querySelector(${JSON.stringify(selector)});node.value=${JSON.stringify(value)};node.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  await waitFor(
    'document.querySelector("#startButton") && !document.querySelector("#startButton").disabled',
  );
  assert.ok(
    await evaluate(
      `document.querySelector(".local-badge").textContent.includes(${JSON.stringify("v" + manifestVersion)})`,
    ),
  );
  const layout = await evaluate(
    '({height:innerHeight,width:innerWidth,bodyHeight:document.body.scrollHeight,screenHeight:screen.availHeight,dpr:devicePixelRatio,rects:Object.fromEntries(["#startButton","#scanProgress","#csvButton","#txtButton"].map(selector=>[selector,document.querySelector(selector).getBoundingClientRect().toJSON()]))})',
  );
  console.log("Popup layout:", layout);
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/${screenshotPrefix}-layout.png`,
    Buffer.from((await command("Page.captureScreenshot")).data, "base64"),
  );
  assert.ok(
    await evaluate(
      '["#startButton", "#scanProgress", "#csvButton", "#txtButton"].every(selector => { const rect = document.querySelector(selector).getBoundingClientRect(); return rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight; })',
    ),
    "Start, progress, and both downloads visible without scrolling",
  );
  assert.equal(
    await evaluate('document.querySelectorAll("input[type=checkbox]").length'),
    0,
  );
  assert.ok(
    await evaluate("document.body.scrollHeight <= innerHeight + 1"),
    "Fixed popup fits the browser viewport",
  );
  async function showTools() {
    if (await evaluate('document.querySelector("#toolsPanel").hidden'))
      await click("#toolsToggle");
  }
  async function hideTools() {
    if (!(await evaluate('document.querySelector("#toolsPanel").hidden')))
      await click("#toolsToggle");
  }
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/${screenshotPrefix}-idle.png`,
    Buffer.from((await command("Page.captureScreenshot")).data, "base64"),
  );
  console.log(
    "Popup viewport/body:",
    await evaluate("({height:innerHeight,body:document.body.scrollHeight})"),
  );
  if (accountSwitch) {
    await click("#startButton");
    await waitFor(
      'document.querySelector("#statusBadge").dataset.status === "complete"',
      90000,
    );
    assert.equal(
      await evaluate('document.querySelector("#resultCount").textContent'),
      "12/12",
    );
    assert.ok(
      await evaluate(
        'document.querySelector("#resultRows").textContent.includes("+6281200000001")',
      ),
    );
    await page.evaluate(() => window.__switchFixtureAccount());
    console.log(
      "First account: 12/12; switched group/layout in the same tab, retaining the content script and DOM containers.",
    );
  }
  if (diagnosedLayout && preview) {
    await evaluate(
      'Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.__initialDiagnosis = text; } } });',
    );
    await showTools();
    await click("#diagnosticsButton");
    await waitFor("Boolean(window.__initialDiagnosis)");
    const initialDiagnosis = await evaluate(
      "JSON.parse(window.__initialDiagnosis)",
    );
    assert.equal(initialDiagnosis.isPreview, true);
    assert.equal(initialDiagnosis.renderedRows, accountSwitch ? 9 : 5);
    assert.equal(initialDiagnosis.visiblePhones, accountSwitch ? 8 : 5);
    assert.equal(initialDiagnosis.visibleAdmins, accountSwitch ? 4 : 3);
    assert.equal(
      initialDiagnosis.scan.status,
      accountSwitch ? "complete" : "idle",
    );
    if (accountSwitch) {
      assert.equal(initialDiagnosis.expectedCount, 370);
      assert.equal(initialDiagnosis.expansionControls, 0);
      assert.equal(initialDiagnosis.scrollScope, "outer_panel");
      assert.equal(initialDiagnosis.scroll.height, 903);
      assert.equal(initialDiagnosis.scroll.totalHeight, 2338);
    }
    await hideTools();
  }
  await click("#startButton");
  await waitFor(
    `document.querySelector("#statusBadge").dataset.status === ${JSON.stringify(stuck ? "partial" : "complete")}${accountSwitch ? ' && document.querySelector("#resultCount").textContent === "370/370"' : ""}`,
    Math.max(90000, virtualCount * 1200),
  );
  assert.equal(
    await evaluate('document.querySelector("#resultCount").textContent'),
    virtualCount
      ? `${exportCount.toLocaleString("id-ID")}/${virtualCount}`
      : "27",
  );
  assert.equal(
    await evaluate('document.querySelectorAll("#resultRows img").length'),
    0,
    "Names rendered as text",
  );
  const counters = await evaluate(
    '({phones:Number(document.querySelector("#phoneCount").textContent.replaceAll(".","")),admins:Number(document.querySelector("#adminCount").textContent.replaceAll(".","")),members:Number(document.querySelector("#memberCount").textContent.replaceAll(".","")),progress:document.querySelector("#scanProgress").getAttribute("aria-valuenow"),unknown:document.querySelector("#scanProgress").dataset.state})',
  );
  assert.equal(counters.phones, virtualCount ? exportCount : 26);
  assert.equal(
    counters.admins + counters.members,
    virtualCount ? exportCount : 27,
  );
  if (virtualCount) {
    assert.equal(counters.admins, expectedAdminCount);
    assert.equal(
      Number(counters.progress),
      stuck ? Math.floor((exportCount / virtualCount) * 100) : 100,
    );
  }
  assert.ok(
    await evaluate(
      'document.querySelectorAll("#logEntries .log-entry").length > 0',
    ),
  );
  assert.ok(
    await evaluate(
      '["#csvButton","#txtButton"].every(selector => document.querySelector(selector).getBoundingClientRect().bottom <= innerHeight)',
    ),
    "Downloads stay visible after results",
  );
  assert.ok(
    await evaluate(
      '(() => { const row = document.querySelector("#resultRows tr"); const rect = row.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; })()',
    ),
    "First result row visible without manual popup scrolling",
  );
  assert.equal(
    await evaluate(
      '!document.querySelector("#notice").hidden && document.querySelector("#notice").classList.contains("error")',
    ),
    false,
  );
  await writeFile(
    `artifacts/${screenshotPrefix}-results.png`,
    Buffer.from((await command("Page.captureScreenshot")).data, "base64"),
  );
  if (virtualCount) {
    assert.equal(
      await evaluate('document.querySelectorAll("#resultRows tr").length'),
      exportCount,
    );
    assert.equal(
      await evaluate(
        'document.querySelectorAll("#resultRows .admin-role").length',
      ),
      expectedAdminCount,
    );
    assert.equal(
      await evaluate(
        'document.querySelectorAll("#resultRows .member-role").length',
      ),
      exportCount - expectedAdminCount,
    );
    if (!accountSwitch)
      assert.equal(
        await evaluate('document.querySelector("#resultRows td").textContent'),
        "404 not found",
      );
    const innerScrolls = await page
      .locator(".name")
      .evaluateAll((nodes) => nodes.map((node) => node.scrollTop));
    assert.ok(
      innerScrolls.every((top) => top === 0),
      "Inner name containers were not scrolled",
    );
    await evaluate(
      'window.__lastBlob = null; window.URL.createObjectURL = blob => { window.__lastBlob = blob; return "blob:test"; };',
    );
    await click("#csvButton");
    const csvText = await evaluate("window.__lastBlob.text()");
    assert.equal(csvText.trim().split("\r\n").length, exportCount + 1);
    assert.ok(
      csvText.includes(
        `"Fixture Group ${virtualCount}","${accountSwitch ? "" : "404 not found"}","'${numberPrefix}0001","Admin"`,
      ),
    );
    assert.ok(
      csvText.includes(numberPrefix + String(exportCount).padStart(4, "0")),
    );
    assert.ok(!csvText.includes("+6287777777777"));
    await click("#txtButton");
    const txtText = await evaluate("window.__lastBlob.text()");
    assert.equal(txtText.trim().split("\r\n").length, exportCount + 1);
    assert.ok(
      txtText.includes(numberPrefix + String(exportCount).padStart(4, "0")),
    );
    await evaluate(
      'Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.__diagnosticText = text; } } });',
    );
    await showTools();
    await click("#copyButton");
    await waitFor("Boolean(window.__diagnosticText)");
    assert.equal(
      (await evaluate("window.__diagnosticText")).trim().split("\n").length,
      exportCount,
    );
    await evaluate("window.__diagnosticText = null");
    await click("#diagnosticsButton");
    await waitFor("Boolean(window.__diagnosticText)");
    const diagnosis = await evaluate("JSON.parse(window.__diagnosticText)");
    assert.equal(diagnosis.expectedCount, virtualCount);
    assert.equal(diagnosis.renderedRows, stuck ? 5 : 4);
    assert.equal(diagnosis.visiblePhones, stuck ? 5 : 4);
    assert.equal(diagnosis.scan.status, stuck ? "partial" : "complete");
    assert.equal(diagnosis.scan.collectedMembers, exportCount);
    assert.equal(
      diagnosis.scan.expansion,
      stuck ? "failed" : preview ? "opened" : "not_needed",
    );
    if (stuck) assert.equal(diagnosis.scan.reason, "open_list_failed");
    if (unlabelled && !stuck)
      assert.equal(diagnosis.transition.recognizedAfterClick, true);
    if (accountSwitch) {
      assert.ok(diagnosis.transition.discoveryPasses >= 2);
      assert.equal(diagnosis.transition.recognizedExisting, false);
      assert.ok(
        !csvText.includes("+628120000"),
        "Previous account numbers were replaced",
      );
      assert.ok(
        !csvText.includes('"Fixture Group 12"'),
        "Previous group was replaced",
      );
    }
    const diagnosticText = JSON.stringify(diagnosis);
    assert.ok(!diagnosticText.includes("628120000"));
    assert.ok(!diagnosticText.includes("Fixture Group"));
    assert.ok(!diagnosticText.includes("404 not found"));
    if (preview) {
      assert.equal(
        await page.evaluate(() => window.__memberExpansionClicks),
        1,
      );
      assert.equal(await page.evaluate(() => window.__mediaExpansionClicks), 0);
      assert.ok(
        !csvText.includes("Preview "),
        "Preview rows were not exported",
      );
    }
    await hideTools();
    assert.deepEqual(errors, []);
    console.log(
      `PASS: ${exportCount}/${virtualCount} virtual members and phones, ${expectedAdminCount} Admin; layout=${diagnosedLayout ? "reported secondary gridcell" : "generic"}; unlabelled=${unlabelled}, stuck=${stuck}; CSV/TXT/clipboard include every collected record.`,
    );
  } else {
    await fill("#searchInput", "Anggota 28");
    assert.equal(
      await evaluate('document.querySelectorAll("#resultRows tr").length'),
      1,
    );
    await evaluate(
      'window.__lastBlob = null; window.URL.createObjectURL = blob => { window.__lastBlob = blob; return "blob:test"; };',
    );
    await click("#csvButton");
    const csvText = await evaluate("window.__lastBlob.text()");
    assert.equal(
      csvText.trim().split("\r\n").length,
      28,
      "Export includes every row despite search",
    );
    assert.ok(csvText.includes("'" + "=HYPERLINK"));
    assert.ok(!csvText.includes("+6289999999999"), "Messages excluded");
    assert.ok(!csvText.includes("+6287777777777"), "About excluded");
    assert.ok(
      csvText.includes(
        '"Komunitas Contoh","Budi Tersimpan","\'+628123450004","Admin","Ya","Tidak","Info kontak"',
      ),
      "Saved admin resolved",
    );
    assert.ok(
      csvText.includes(
        '"Komunitas Contoh","Budi Tersimpan","\'+628123450007","Member","Tidak","Ya","Info kontak"',
      ),
      "Duplicate display names resolved from separate rows",
    );
    assert.ok(
      csvText.includes(
        '"Komunitas Contoh","Nomor pribadi","","Member","Tidak","Ya","Belum terbaca"',
      ),
      "Unavailable number retained",
    );
    await fill("#searchInput", "");
    await showTools();
    await click("#clearButton");
    await waitFor('document.querySelector("#resultCount").textContent === "0"');
    assert.equal(
      await evaluate('document.querySelector("#csvButton").disabled'),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: virtual list, 27 members / 26 numbers, saved contacts with duplicate names, Admin/Member, full CSV, unknown number retained, safe rendering, clear.",
    );
  }
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}

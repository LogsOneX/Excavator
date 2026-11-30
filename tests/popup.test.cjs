const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

const idleState = () => ({
  status: "idle",
  rows: [],
  groupName: "",
  message: "",
});
const member = (index, extra = {}) => ({
  name: `Anggota ${index}`,
  phone: `+628120000${String(index).padStart(4, "0")}`,
  role: "Member",
  ...extra,
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function popup({
  url = "https://web.whatsapp.com/",
  injected = false,
  initialState = idleState(),
  startState = {
    status: "complete",
    rows: [member(1, { name: "<img onerror=alert(1)>" })],
    groupName: "Grup uji",
    message: "Selesai",
  },
} = {}) {
  const dom = new JSDOM(readFileSync("extension/popup/popup.html", "utf8"), {
    url: "https://extension.test/popup/popup.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const calls = [],
    requests = [],
    downloads = [],
    clipboard = [];
  let installed = injected;
  let state = initialState;
  let pollCallback;
  const blobs = new Map();
  dom.window.Blob = Blob;
  dom.window.URL.createObjectURL = (blob) => {
    const key = `blob:test-${blobs.size}`;
    blobs.set(key, blob);
    return key;
  };
  dom.window.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, blob: blobs.get(this.href) });
  };
  Object.defineProperty(dom.window.navigator, "clipboard", {
    value: { writeText: async (value) => clipboard.push(value) },
  });
  dom.window.setInterval = (callback) => {
    pollCallback = callback;
    return 1;
  };
  dom.window.clearInterval = () => {};
  dom.window.browser = {
    runtime: {},
    tabs: {
      query: async () => [{ id: 7, url }],
      sendMessage: async (id, request) => {
        calls.push(request.command);
        requests.push(request);
        if (!installed)
          throw new Error(
            "Could not establish connection. Receiving end does not exist.",
          );
        if (request.command === "start") state = startState;
        if (request.command === "clear") state = idleState();
        return { ok: true, state };
      },
    },
    scripting: {
      executeScript: async (details) => {
        calls.push(details);
        installed = true;
        return [{ frameId: 0 }];
      },
    },
  };
  dom.window.eval(readFileSync("extension/lib/phone.js", "utf8"));
  dom.window.eval(readFileSync("extension/popup/popup.js", "utf8"));
  await flush();
  await flush();
  return {
    dom,
    calls,
    requests,
    downloads,
    clipboard,
    document: dom.window.document,
    async update(next) {
      state = next;
      assert.equal(typeof pollCallback, "function");
      pollCallback();
      await flush();
      await flush();
    },
    async submit() {
      dom.window.document
        .querySelector("#scanForm")
        .dispatchEvent(
          new dom.window.Event("submit", { bubbles: true, cancelable: true }),
        );
      await flush();
      await flush();
    },
  };
}

test("API Promise Firefox: injeksi script, hasil aman, dan penghapusan data", async (t) => {
  const app = await popup();
  t.after(() => app.dom.window.close());
  const injection = app.calls.find((value) => typeof value === "object");
  assert.deepEqual(Array.from(injection.files), [
    "lib/phone.js",
    "lib/participants.js",
    "lib/contact-info.js",
    "lib/dom.js",
    "content.js",
  ]);
  assert.equal(app.document.querySelector("#startButton").disabled, false);
  await app.submit();
  assert.equal(app.document.querySelector("#resultCount").textContent, "1");
  assert.equal(app.document.querySelector("#resultRows img"), null);
  assert.ok(
    app.document
      .querySelector("#resultRows")
      .textContent.includes("<img onerror=alert(1)>"),
  );
  app.document.querySelector("#clearButton").click();
  await flush();
  await flush();
  assert.equal(app.document.querySelector("#resultCount").textContent, "0");
  assert.equal(app.document.querySelector("#csvButton").disabled, true);
});

test("menolak origin tiruan WhatsApp sebelum injeksi apa pun", async (t) => {
  const app = await popup({ url: "https://web.whatsapp.com.example.org/" });
  t.after(() => app.dom.window.close());
  assert.equal(app.calls.length, 0);
  assert.equal(app.document.querySelector("#startButton").disabled, true);
  assert.equal(app.document.querySelector("#notice").hidden, false);
  assert.ok(
    app.document
      .querySelector("#notice")
      .textContent.includes("Buka WhatsApp Web"),
  );
});

test("nama grup siap tampil sebelum START dan pemindaian selalu memakai fitur otomatis", async (t) => {
  const app = await popup({
    injected: true,
    initialState: {
      ...idleState(),
      availableGroup: { groupName: "Komunitas 370", expectedCount: 370 },
      options: {
        autoScroll: false,
        resolveContacts: false,
        defaultCountryCode: "62",
      },
    },
  });
  t.after(() => app.dom.window.close());
  assert.equal(
    app.document.querySelector("#groupName").textContent,
    "Komunitas 370",
  );
  assert.equal(
    app.document.querySelectorAll('input[type="checkbox"]').length,
    0,
  );
  assert.equal(app.document.querySelector("#phoneCount").textContent, "0");
  assert.match(app.document.querySelector("#progressText").textContent, /370/);
  await app.submit();
  const request = app.requests.find((request) => request.command === "start");
  assert.deepEqual(JSON.parse(JSON.stringify(request.options)), {
    autoScroll: true,
    resolveContacts: true,
    defaultCountryCode: "62",
  });
});

test("kartu nomor, admin, member dan progress mengikuti hasil langsung", async (t) => {
  const app = await popup({ injected: true });
  t.after(() => app.dom.window.close());
  await app.update({
    status: "running",
    groupName: "Grup aktif",
    expectedCount: 10,
    startedAt: 100,
    rows: [member(1, { role: "Admin" }), member(2), member(3, { phone: "" })],
    message: "Sedang membaca anggota",
  });
  assert.equal(app.document.querySelector("#phoneCount").textContent, "2");
  assert.equal(app.document.querySelector("#adminCount").textContent, "1");
  assert.equal(app.document.querySelector("#memberCount").textContent, "2");
  assert.equal(
    app.document.querySelector("#scanProgress").getAttribute("role"),
    "progressbar",
  );
  assert.equal(
    app.document.querySelector("#scanProgress").getAttribute("aria-valuenow"),
    "30",
  );
  assert.match(
    app.document.querySelector("#progressText").textContent,
    /3\s*\/\s*10/,
  );
  assert.equal(app.document.querySelector("#startButton").disabled, true);
  assert.equal(app.document.querySelector("#stopButton").hidden, false);
});

test("progress tanpa total tetap tidak pasti dan hasil sebagian tidak mengaku 100 persen", async (t) => {
  const app = await popup({ injected: true });
  t.after(() => app.dom.window.close());
  const rows = Array.from({ length: 10 }, (_, i) => member(i + 1));
  const progress = app.document.querySelector("#scanProgress");
  await app.update({
    status: "running",
    groupName: "Tanpa total",
    rows,
    startedAt: 100,
  });
  assert.equal(progress.hasAttribute("aria-valuenow"), false);
  assert.doesNotMatch(
    app.document.querySelector("#progressText").textContent,
    /100\s*%|NaN/,
  );
  for (const status of ["running", "partial", "stopped", "error"]) {
    await app.update({
      status,
      groupName: "Grup uji",
      rows,
      expectedCount: 10,
      startedAt: 100,
    });
    assert.ok(
      Number(progress.getAttribute("aria-valuenow")) < 100,
      `${status} belum selesai`,
    );
    assert.equal(app.document.querySelector("#csvButton").disabled, false);
  }
  await app.update({
    status: "complete",
    groupName: "Grup uji",
    rows,
    expectedCount: 10,
    startedAt: 100,
  });
  assert.equal(progress.getAttribute("aria-valuenow"), "100");
});

test("LOG aman, tidak menggandakan polling identik, dan bersih pada pemindaian baru", async (t) => {
  const app = await popup({ injected: true });
  t.after(() => app.dom.window.close());
  const hostileMessage =
    'Memeriksa <img src=x onerror="alert(1)"> pada daftar anggota';
  const running = {
    status: "running",
    groupName: "Grup uji",
    expectedCount: 10,
    startedAt: 100,
    rows: [member(1)],
    message: hostileMessage,
  };
  await app.update(running);
  const log = app.document.querySelector("#logEntries");
  assert.equal(log.getAttribute("role"), "log");
  assert.equal(log.getAttribute("aria-live"), "polite");
  assert.equal(log.querySelector("img"), null);
  assert.ok(log.textContent.includes(hostileMessage));
  const entries = log.children.length;
  await app.update(running);
  await app.update(running);
  assert.equal(log.children.length, entries);
  await app.update({
    ...running,
    startedAt: 200,
    message: "Memeriksa pemindaian kedua",
  });
  assert.equal(log.textContent.includes(hostileMessage), false);
  assert.ok(log.textContent.includes("Memeriksa pemindaian kedua"));
});

test("alat sekunder bisa ditutup dengan Escape dan fokus kembali ke tombol", async (t) => {
  const app = await popup({ injected: true });
  t.after(() => app.dom.window.close());
  const toggle = app.document.querySelector("#toolsToggle");
  const panel = app.document.querySelector("#toolsPanel");
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  toggle.click();
  assert.equal(panel.hidden, false);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  app.document.querySelector("#countryCode").focus();
  app.document.dispatchEvent(
    new app.dom.window.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
    }),
  );
  assert.equal(panel.hidden, true);
  assert.equal(app.document.activeElement, toggle);
  toggle.click();
  app.document.querySelector("#groupName").click();
  assert.equal(panel.hidden, true);
});

test("CSV dan TXT tetap memuat semua anggota ketika tabel difilter", async (t) => {
  const rows = [
    member(1, { name: "Alpha", role: "Admin" }),
    member(2, { name: "Beta" }),
    member(3, { name: "Gamma", phone: "" }),
  ];
  const app = await popup({
    injected: true,
    initialState: {
      status: "partial",
      rows,
      groupName: "Grup ekspor",
      expectedCount: 4,
      message: "3 dari 4 anggota terbaca",
    },
  });
  t.after(() => app.dom.window.close());
  const search = app.document.querySelector("#searchInput");
  search.value = "Alpha";
  search.dispatchEvent(new app.dom.window.Event("input", { bubbles: true }));
  assert.equal(app.document.querySelectorAll("#resultRows tr").length, 1);
  app.document.querySelector("#csvButton").click();
  app.document.querySelector("#txtButton").click();
  assert.equal(app.downloads.length, 2);
  for (const [index, extension] of ["csv", "txt"].entries()) {
    const download = app.downloads[index];
    assert.ok(download.name.startsWith("Grup-ekspor-"));
    assert.ok(download.name.endsWith(`.${extension}`));
    const text = await download.blob.text();
    for (const value of [
      "Grup ekspor",
      "Alpha",
      "Beta",
      "Gamma",
      "Admin",
      "Member",
      rows[1].phone,
    ]) {
      assert.ok(text.includes(value), `${extension} menyertakan ${value}`);
    }
  }
  app.document.querySelector("#copyButton").click();
  await flush();
  assert.equal(app.clipboard[0], `${rows[0].phone}\n${rows[1].phone}`);
});

test("START membuka alat dan memfokuskan kode negara yang tidak valid", async (t) => {
  const app = await popup({ injected: true });
  t.after(() => app.dom.window.close());
  const input = app.document.querySelector("#countryCode");
  const tools = app.document.querySelector("#toolsPanel");
  const start = app.document.querySelector("#startButton");
  input.value = "0x";
  assert.equal(tools.hidden, true);
  start.click();
  await flush();
  await flush();
  assert.equal(
    app.requests.filter((request) => request.command === "start").length,
    0,
  );
  assert.equal(tools.hidden, false);
  assert.equal(app.document.activeElement, input);
  const notice = app.document.querySelector("#notice");
  assert.equal(notice.hidden, false);
  assert.equal(notice.getAttribute("role"), "alert");
  assert.match(notice.textContent, /kode negara/i);
  input.value = "62";
  start.click();
  await flush();
  await flush();
  const starts = app.requests.filter((request) => request.command === "start");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].options.defaultCountryCode, "62");
});

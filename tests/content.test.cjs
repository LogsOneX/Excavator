const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

function runtime({
  rows = [{ phone: "+6281234567890", name: "Andi" }],
  virtual = false,
  virtualCount = 4,
  advanceTime = false,
} = {}) {
  const dom = new JSDOM('<!doctype html><div id="list"></div>', {
    url: "https://web.whatsapp.com/",
    runScripts: "outside-only",
  });
  const { window } = dom;
  const listeners = [];
  let valid = true;
  let loading = false;
  let index = 0;
  let top = 0;
  const list = window.document.querySelector("#list");
  Object.defineProperties(list, {
    clientHeight: { value: 100 },
    scrollHeight: {
      get: () => (virtual ? (virtualCount - 1) * 80 + 100 : 100),
    },
    scrollTop: {
      get: () => top,
      set: (value) => {
        top = Math.max(
          0,
          Math.min(virtual ? (virtualCount - 1) * 80 : 0, value),
        );
        index = Math.floor(top / 80);
      },
    },
  });
  const context = { root: list, scrollElement: list, groupName: "Grup Uji" };
  window.chrome = {
    runtime: {
      id: "test-extension",
      onMessage: { addListener: (fn) => listeners.push(fn) },
    },
  };
  window.WAGroupTools = {
    findParticipantContext: () => {
      if (!valid) throw new Error("Daftar anggota tidak ditemukan");
      return context;
    },
    collectParticipants: () =>
      virtual
        ? [
            {
              phone: "+62812" + String(index).padStart(7, "0"),
              name: "Nama " + index,
            },
          ]
        : rows,
    isContextValid: () => valid,
    isParticipantLoading: () => loading,
  };
  // Timers accelerated; production wait/termination behavior is otherwise unchanged.
  const timer = window.setTimeout.bind(window);
  let elapsed = 0;
  if (advanceTime) window.Date.now = () => 1000000 + elapsed;
  window.setTimeout = (fn, ms) =>
    timer(
      () => {
        if (advanceTime) elapsed += ms + 60000;
        fn();
      },
      Math.min(ms, advanceTime ? 0 : 3),
    );
  const source = readFileSync("extension/content.js", "utf8");
  window.eval(source);
  const request = (command, options) => {
    let response;
    listeners[0](
      { type: "WA_GROUP_SCRAPER", command, options },
      { id: "test-extension" },
      (value) => {
        response = value;
      },
    );
    return response;
  };
  return {
    dom,
    window,
    request,
    listeners,
    list,
    source,
    invalidate: () => {
      valid = false;
    },
    setLoading: (value) => {
      loading = value;
    },
  };
}

async function untilDone(app, polls = 100) {
  for (let i = 0; i < polls; i++) {
    const response = app.request("status");
    if (response.state.status !== "running") return response.state;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Scan tidak berhenti");
}

test("diagnosis membedakan belum mulai dan hasil scan tanpa menyertakan identitas anggota", async () => {
  const app = runtime();
  app.window.WAGroupTools.describeParticipantContext = () => ({
    renderedRows: 1,
    visiblePhones: 1,
  });
  try {
    assert.equal(app.request("diagnostics").diagnostics.scan.status, "idle");
    app.request("start", { autoScroll: false });
    await untilDone(app);
    const diagnosis = app.request("diagnostics").diagnostics;
    assert.equal(diagnosis.scan.status, "complete");
    assert.equal(diagnosis.scan.collectedMembers, 1);
    assert.equal(diagnosis.scan.collectedPhones, 1);
    const serialized = JSON.stringify(diagnosis);
    assert.ok(!serialized.includes("6281234567890"));
    assert.ok(!serialized.includes("Andi"));
    assert.ok(!serialized.includes("Grup Uji"));
  } finally {
    app.dom.window.close();
  }
});

test("status awal menyediakan nama grup tanpa memulai pemindaian atau mengubah hasil", () => {
  const app = runtime();
  try {
    const state = app.request("status").state;
    assert.equal(state.status, "idle");
    assert.equal(state.groupName, "");
    assert.equal(state.availableGroup.groupName, "Grup Uji");
    assert.equal(state.rows.length, 0);
    assert.equal(state.passes, 0);
    app.invalidate();
    assert.equal(app.request("status").state.availableGroup, null);
  } finally {
    app.dom.window.close();
  }
});

test("mode tampilan langsung, duplikat, dan injeksi idempoten", async () => {
  const app = runtime({
    rows: [
      { phone: "+6281234567890", name: "" },
      { phone: "+6281234567890", name: "Andi" },
    ],
  });
  app.window.eval(app.source);
  assert.equal(app.listeners.length, 1);
  app.request("start", { autoScroll: false });
  const state = await untilDone(app);
  assert.equal(state.status, "complete");
  assert.equal(state.rows.length, 1);
  assert.equal(state.rows[0].name, "Andi");
  assert.equal(state.reason, "visible_only");
  app.dom.window.close();
});

test("lebih dari 900 putaran dan 30 menit tetap sampai anggota terakhir meski total awal 75", async () => {
  const app = runtime({ virtual: true, virtualCount: 1005, advanceTime: true });
  app.window.WAGroupTools.findParticipantContext = () => ({
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup besar",
    expectedCount: 75,
  });
  try {
    app.request("start", { autoScroll: true });
    const state = await untilDone(app, 4000);
    assert.equal(state.status, "complete");
    assert.equal(state.reason, "end_of_list");
    assert.equal(state.rows.length, 1005);
    assert.ok(state.passes > 900);
    assert.ok(state.finishedAt - state.startedAt > 30 * 60 * 1000);
    assert.ok(state.rows.some((row) => row.name === "Nama 1004"));
  } finally {
    app.dom.window.close();
  }
});

test("pratinjau disimpan lebih dahulu lalu daftar lengkap dibaca tanpa duplikat", async () => {
  const app = runtime();
  const preview = {
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup besar",
    expectedCount: 240,
    isPreview: true,
  };
  const expanded = { ...preview, isPreview: false };
  let opened = false;
  app.window.WAGroupTools.findParticipantContext = () => preview;
  app.window.WAGroupTools.openFullParticipantList = async (context) => {
    assert.equal(context, preview);
    opened = true;
    return expanded;
  };
  app.window.WAGroupTools.collectParticipants = (context) => {
    if (context === preview) {
      assert.equal(opened, false);
      return Array.from({ length: 5 }, (_, i) => ({
        name: "Nama " + i,
        phone: "+62812" + String(i).padStart(7, "0"),
        role: "Admin",
      }));
    }
    assert.ok(opened);
    assert.equal(context, expanded);
    return Array.from({ length: 240 }, (_, i) => ({
      name: "Nama " + i,
      phone: "+62812" + String(i).padStart(7, "0"),
    }));
  };
  try {
    app.request("start", { autoScroll: true });
    const state = await untilDone(app);
    assert.equal(state.status, "complete");
    assert.equal(state.rows.length, 240);
  } finally {
    app.dom.window.close();
  }
});

test("kegagalan mengenali panel lengkap mempertahankan lima nomor pratinjau", async () => {
  const app = runtime();
  const preview = {
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup besar",
    expectedCount: 75,
    isPreview: true,
  };
  app.window.WAGroupTools.findParticipantContext = () => preview;
  app.window.WAGroupTools.collectParticipantEntries = () =>
    Array.from({ length: 5 }, (_, i) => ({
      key: "preview:" + i,
      phone: "+62812" + String(i).padStart(7, "0"),
      name: "Kontak " + i,
      role: "Admin",
    }));
  let resolverCalls = 0;
  app.window.WAGroupTools.resolveParticipantPhone = async () => {
    resolverCalls++;
    throw new Error("No lookup before full list");
  };
  app.window.WAGroupTools.openFullParticipantList = async () => {
    assert.equal(app.request("status").state.rows.length, 5);
    throw new Error("Daftar lengkap belum dikenali");
  };
  try {
    app.request("start");
    const state = await untilDone(app);
    assert.equal(state.status, "partial");
    assert.equal(state.reason, "open_list_failed");
    assert.equal(state.expansion, "failed");
    assert.equal(state.rows.length, 5);
    assert.equal(state.rows.filter((row) => row.phone).length, 5);
    assert.equal(state.rows.filter((row) => row.role === "Admin").length, 5);
    assert.equal(resolverCalls, 0);
    assert.match(state.message, /5\/75/);
  } finally {
    app.dom.window.close();
  }
});

test("mode tanpa gulir tetap membaca pratinjau tanpa membuka panel", async () => {
  const app = runtime({ rows: [{ name: "Nama", phone: "+6281234567890" }] });
  app.window.WAGroupTools.findParticipantContext = () => ({
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup",
    expectedCount: 75,
    isPreview: true,
  });
  app.window.WAGroupTools.openFullParticipantList = async () => {
    throw new Error("Should not open");
  };
  try {
    app.request("start", { autoScroll: false });
    const state = await untilDone(app);
    assert.equal(state.status, "partial");
    assert.equal(state.rows.length, 1);
    assert.equal(state.expansion, "visible_only");
  } finally {
    app.dom.window.close();
  }
});

test("akumulasi daftar virtual, deteksi akhir, dan pemulihan scroll", async () => {
  const app = runtime({ virtual: true });
  app.list.scrollTop = 65;
  app.request("start", { autoScroll: true });
  const state = await untilDone(app);
  assert.equal(state.status, "complete");
  assert.equal(state.reason, "end_of_list");
  assert.equal(state.rows.length, 4);
  assert.equal(app.list.scrollTop, 65);
  app.dom.window.close();
});

test("stop, start ulang, dan clear tidak ditimpa scan lama", async () => {
  const app = runtime({ virtual: true });
  app.request("start", { autoScroll: true });
  assert.equal(app.request("stop").state.status, "stopped");
  app.request("start", { autoScroll: false });
  assert.equal((await untilDone(app)).status, "complete");
  app.request("clear");
  await new Promise((resolve) => setTimeout(resolve, 20));
  const state = app.request("status").state;
  assert.equal(state.status, "idle");
  assert.equal(state.rows.length, 0);
  app.dom.window.close();
});

test("panel ditutup menghentikan scan dengan hasil parsial", async () => {
  const app = runtime({ virtual: true });
  app.request("start", { autoScroll: true });
  app.invalidate();
  const state = await untilDone(app);
  assert.equal(state.status, "error");
  assert.equal(state.rows.length, 1);
  assert.equal(state.reason, "context_changed");
  app.dom.window.close();
});

test("menolak pengirim lain dan daftar yang tidak ada", () => {
  const app = runtime();
  let response;
  app.listeners[0](
    { type: "WA_GROUP_SCRAPER", command: "start" },
    { id: "other" },
    (value) => {
      response = value;
    },
  );
  assert.equal(response, undefined);
  app.invalidate();
  assert.equal(app.request("start").ok, false);
  assert.equal(app.request("status").state.status, "idle");
  app.dom.window.close();
});

test("indikator loading mencegah deteksi akhir prematur", async () => {
  const app = runtime();
  app.setLoading(true);
  app.request("start", { autoScroll: true });
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(app.request("status").state.status, "running");
  app.setLoading(false);
  assert.equal((await untilDone(app)).status, "complete");
  app.dom.window.close();
});

test("dua nama tersimpan sama diproses per baris; peran dan anggota tanpa nomor dipertahankan", async () => {
  const app = runtime();
  const entries = [
    { key: "pos:1", phone: "", name: "Budi", role: "Admin" },
    { key: "pos:2", phone: "", name: "Budi", role: "Member" },
    { key: "pos:3", phone: "", name: "Sari", role: "Member" },
  ];
  let calls = 0;
  app.window.WAGroupTools.collectParticipantEntries = () => entries;
  app.window.WAGroupTools.resolveParticipantPhone = async (context, entry) => {
    calls++;
    return {
      context,
      phone:
        entry.key === "pos:3" ? null : "+628123456789" + entry.key.slice(-1),
    };
  };
  app.request("start", { autoScroll: false });
  const state = await untilDone(app);
  assert.equal(state.rows.length, 3);
  assert.equal(state.rows.filter((row) => row.phone).length, 2);
  assert.equal(state.rows[0].role, "Admin");
  assert.equal(state.rows[1].name, "Budi");
  assert.equal(state.rows[2].name, "Sari");
  assert.equal(calls, 3);
  app.dom.window.close();
});

test("stop saat lookup menunggu pemulihan panel dan menolak start sampai selesai", async () => {
  const app = runtime();
  app.window.WAGroupTools.collectParticipantEntries = () => [
    { key: "pos:1", phone: "", name: "Budi", role: "Admin" },
  ];
  app.window.WAGroupTools.resolveParticipantPhone = async (
    context,
    entry,
    options,
  ) => {
    await new Promise((resolve) =>
      options.signal.addEventListener("abort", resolve, { once: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    options.onContextRestored(context);
    throw new app.window.DOMException("Dihentikan", "AbortError");
  };
  app.request("start", { autoScroll: false });
  assert.equal(app.request("stop").state.status, "stopping");
  assert.equal(app.request("start").state.status, "stopping");
  await new Promise((resolve) => setTimeout(resolve, 30));
  const state = app.request("status").state;
  assert.equal(state.status, "stopped");
  assert.equal(state.rows.length, 1);
  assert.equal(state.rows[0].role, "Admin");
  app.dom.window.close();
});

test("empat nama dari 75 anggota tidak dilaporkan sebagai pemindaian selesai", async () => {
  const app = runtime({
    rows: Array.from({ length: 4 }, (_, i) => ({
      name: "Anggota " + i,
      phone: "",
    })),
  });
  app.window.WAGroupTools.findParticipantContext = () => ({
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup uji",
    expectedCount: 75,
  });
  app.request("start", { autoScroll: true });
  const state = await untilDone(app);
  assert.equal(state.status, "partial");
  assert.equal(state.expectedCount, 75);
  assert.ok(state.message.includes("4/75"));
  assert.ok(state.message.includes("bukan bukti nomor disembunyikan"));
  app.dom.window.close();
});

test("daftar kosong tanpa total tidak dilaporkan selesai", async () => {
  const app = runtime({ rows: [] });
  try {
    app.request("start", { autoScroll: true });
    const state = await untilDone(app);
    assert.equal(state.status, "partial");
    assert.equal(state.reason, "no_members");
    assert.equal(state.rows.length, 0);
  } finally {
    app.dom.window.close();
  }
});

test("baris yang terlewat diperiksa ulang pada daftar asli sebelum beralih ke kontainer lain", async () => {
  const app = runtime({ virtual: true });
  const tools = app.window.WAGroupTools;
  const context = {
    root: app.list,
    scrollElement: app.list,
    groupName: "Grup",
    expectedCount: 4,
  };
  const alternative = app.window.document.createElement("div");
  app.window.document.body.append(alternative);
  Object.defineProperties(alternative, {
    clientHeight: { value: 100 },
    scrollHeight: { value: 100 },
  });
  let resets = 0,
    alternatives = 0;
  app.list.addEventListener("scroll", () => {
    if (app.list.scrollTop === 0) resets++;
  });
  tools.findParticipantContext = () => context;
  tools.refreshParticipantContext = (old, { avoidScrollElements } = {}) => {
    if (
      avoidScrollElements?.has(app.list) &&
      !avoidScrollElements.has(alternative)
    ) {
      alternatives++;
      return { ...context, scrollElement: alternative };
    }
    return null;
  };
  tools.collectParticipants = () => {
    const index = Math.floor(app.list.scrollTop / 80);
    if (index === 2 && resets < 2) return [];
    return [
      {
        phone: "+62812" + String(index).padStart(7, "0"),
        name: "Anggota " + index,
      },
    ];
  };
  try {
    app.request("start", { autoScroll: true });
    const state = await untilDone(app, 200);
    assert.equal(state.status, "complete");
    assert.equal(state.rows.length, 4);
    assert.ok(state.recoveries > 0);
    assert.equal(alternatives, 0, "Daftar asli diperiksa lebih rapat dahulu");
  } finally {
    app.dom.window.close();
  }
});

test("pemulihan konteks pada elemen gulir yang sama tetap mengembalikan posisi asal", async () => {
  const app = runtime({ virtual: true });
  const tools = app.window.WAGroupTools;
  const old = { root: app.list, scrollElement: app.list, groupName: "Grup" };
  const refreshed = { ...old, expectedCount: 1 };
  let replaced = false;
  app.list.scrollTop = 65;
  tools.findParticipantContext = () => old;
  tools.isContextValid = (context) =>
    replaced ? context === refreshed : context === old;
  tools.collectParticipantEntries = () => [
    { key: "saved:1", name: "Budi", phone: "", role: "Admin" },
  ];
  tools.resolveParticipantPhone = async () => {
    app.list.scrollTop = 160;
    replaced = true;
    return { context: refreshed, phone: "+6281234567890" };
  };
  try {
    app.request("start", { autoScroll: false });
    const state = await untilDone(app);
    assert.equal(state.status, "complete");
    assert.equal(state.rows[0].phone, "+6281234567890");
    assert.equal(app.list.scrollTop, 65);
  } finally {
    app.dom.window.close();
  }
});

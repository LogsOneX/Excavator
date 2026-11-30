const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

const header =
  '<div id="main"><header><span title="Komunitas Contoh" dir="auto">Komunitas Contoh</span></header><div data-testid="conversation-panel-messages"><div data-pre-plain-text="pesan">+6289999999999</div></div></div>';
const row = (phone, name = "") =>
  `<div role="listitem"><div role="button"><div data-testid="cell-frame-title"><span dir="auto" title="${phone}">${phone}</span></div>${name ? `<span data-testid="pushname">~ ${name}</span>` : ""}<div data-testid="cell-frame-secondary"><span title="+6287777777777">Hubungi +6287777777777</span></div></div></div>`;
const diagnosedRow = (
  detail,
  { name = "~Kontak tersimpan", badge = "", extra = "" } = {},
) =>
  `<div role="listitem" data-testid="list-item-1"><div role="button"><div data-testid="cell-frame-container"><div><div><div><div></div></div></div></div><div><div role="gridcell"><div data-testid="cell-frame-title"><div><span dir="auto" title="${name}">${name}</span></div></div><div data-testid="cell-frame-primary-detail">${badge}</div></div><div data-testid="cell-frame-secondary"><div><div>Nomor WhatsApp</div></div><div role="gridcell">${detail}</div></div>${extra}</div></div></div></div>`;
function page(markup) {
  const dom = new JSDOM(header + markup, {
    url: "https://web.whatsapp.com/",
    runScripts: "outside-only",
  });
  dom.window.eval(readFileSync("extension/lib/phone.js", "utf8"));
  dom.window.eval(readFileSync("extension/lib/participants.js", "utf8"));
  return { dom, document: dom.window.document, tools: dom.window.WAGroupTools };
}

test("struktur diagnosis Brave: nomor span tanpa title/dir di secondary dan marker admin dibaca", () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${diagnosedRow("<span>\u200e+62\u00a0812-3456-7890\u200f</span><span></span><span></span>", { badge: '<div data-testid="group-admin-marker">Admin grup</div>' })}<button>Lihat semua (74 lainnya)</button></section></aside>`,
  );
  try {
    const context = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const entries = app.tools.collectParticipantEntries(context);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].name, "Kontak tersimpan");
    assert.equal(entries[0].phone, "+6281234567890");
    assert.equal(entries[0].role, "Admin");
    const diagnosis = app.tools.describeParticipantContext(context);
    assert.equal(diagnosis.visiblePhones, 1);
    assert.equal(diagnosis.visibleAdmins, 1);
  } finally {
    app.dom.window.close();
  }
});

test("secondary identitas menerima duplikat nomor sama dan menolak nomor ambigu/prosa/About/tersembunyi", () => {
  const samples = [
    [
      "<span>+6281111111111</span><span>+6281111111111</span>",
      "+6281111111111",
    ],
    ["<span>+6281111111111</span><span>+6282222222222</span>", ""],
    ["<span>Hubungi +6281111111111</span>", ""],
    ["<span>Hubungi </span><span>+6281111111111</span>", ""],
    ['<span data-testid="contact-about">+6281111111111</span>', ""],
    ['<span aria-label="About">+6281111111111</span>', ""],
    ["<span hidden>+6281111111111</span>", ""],
    ["<span><bdi>+62</bdi> 811-1111-1111</span>", "+6281111111111"],
    [
      "<span>+6281111111111<span hidden>+6282222222222</span></span>",
      "+6281111111111",
    ],
  ];
  for (const [markup, phone] of samples) {
    const app = page(
      `<div role="dialog" aria-label="Participants">${diagnosedRow(markup)}</div>`,
    );
    try {
      const entry = app.tools.collectParticipantEntries(
        app.tools.findParticipantContext(app.document),
      )[0];
      assert.equal(entry.phone, phone, markup);
    } finally {
      app.dom.window.close();
    }
  }
});

test("marker admin eksplisit tidak bergantung pembacaan nomor atau posisi wrapper utama", () => {
  for (const [badge, role] of [
    ['<div data-testid="group-admin-marker">Admin grup</div>', "Admin"],
    [
      '<div data-testid="group-admin-marker" aria-hidden="true"></div>',
      "Admin",
    ],
    ['<div data-testid="group-admin-marker" hidden>Admin grup</div>', "Member"],
    [
      '<div data-testid="group-admin-marker" style="display:none">Admin grup</div>',
      "Member",
    ],
  ]) {
    const app = page(
      `<div role="dialog" aria-label="Participants">${diagnosedRow("<span>Belum tersedia</span>", { badge })}</div>`,
    );
    try {
      const entry = app.tools.collectParticipantEntries(
        app.tools.findParticipantContext(app.document),
      )[0];
      assert.equal(entry.phone, "");
      assert.equal(entry.role, role, badge);
    } finally {
      app.dom.window.close();
    }
  }
});

test("dialog Indonesia, deduplikasi baris bertingkat, nama dan nomor lokal", () => {
  const app = page(
    `<div role="dialog" aria-label="Anggota grup">${row("+62 812-3456-7890", "Andi")}${row("0812 3456 7890")}${row("Budi")}</div>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  assert.equal(context.groupName, "Komunitas Contoh");
  const rows = app.tools.collectParticipants(context);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phone, "+6281234567890");
  assert.equal(rows[0].name, "Andi");
  app.dom.window.close();
});

test("dialog berlabel heading Inggris dan kode negara pilihan", () => {
  const app = page(
    `<div role="dialog"><header><h2>Group members</h2></header>${row("07700 900123")}</div>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  assert.equal(
    app.tools.collectParticipants(context, "44")[0].phone,
    "+447700900123",
  );
  app.dom.window.close();
});

test("nomor pada About/status dan baris tersembunyi tidak dibaca", () => {
  const app = page(
    `<div role="dialog" aria-label="Participants">${row("Budi")}<div hidden>${row("+6281111111111")}</div><div style="display:none">${row("+6282222222222")}</div><div aria-hidden="true">${row("+6283333333333")}</div>${row("+6284444444444")}</div>`,
  );
  const rows = app.tools.collectParticipants(
    app.tools.findParticipantContext(app.document),
  );
  assert.deepEqual(
    Array.from(rows, (x) => x.phone),
    ["+6284444444444"],
  );
  app.dom.window.close();
});

test("status title tidak dipilih saat identitas pertama tidak memiliki title", () => {
  const app = page(
    '<div role="dialog" aria-label="Participants"><div role="listitem"><span dir="auto">Budi</span><span title="+6281111111111">+6281111111111</span></div></div>',
  );
  assert.equal(
    app.tools.collectParticipants(
      app.tools.findParticipantContext(app.document),
    ).length,
    0,
  );
  app.dom.window.close();
});

test("panel Info grup dibatasi pada bagian anggota", () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>2 anggota</h3>${row("+6281111111111")}${row("+6282222222222")}</section><section><h3>Keluar dari grup</h3>${row("+6285555555555")}</section></aside>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  assert.deepEqual(
    Array.from(app.tools.collectParticipants(context), (x) => x.phone),
    ["+6281111111111", "+6282222222222"],
  );
  app.dom.window.close();
});

test("tidak membaca nomor dari chat, kontak biasa, atau dialog tanpa label anggota", () => {
  for (const markup of [
    "",
    `<div role="dialog" aria-label="Contact info">${row("+6281111111111")}</div>`,
    '<div role="log"><h2>Participants</h2><div role="listitem"><span title="+6281111111111">+6281111111111</span></div></div>',
  ]) {
    const app = page(markup);
    assert.throws(
      () => app.tools.findParticipantContext(app.document),
      /Buka grup/,
    );
    app.dom.window.close();
  }
});

test("panel ditutup, heading berubah, atau nama grup berubah membuat konteks invalid", () => {
  for (const change of [
    (app) => app.document.querySelector('[role="dialog"]').remove(),
    (app) =>
      app.document
        .querySelector('[role="dialog"]')
        .setAttribute("aria-label", "Contact info"),
    (app) =>
      app.document
        .querySelector("#main header span")
        .setAttribute("title", "Grup Kedua"),
  ]) {
    const app = page(
      `<div role="dialog" aria-label="Participants">${row("+6281111111111")}</div>`,
    );
    const context = app.tools.findParticipantContext(app.document);
    assert.equal(app.tools.isContextValid(context), true);
    change(app);
    assert.equal(app.tools.isContextValid(context), false);
    assert.throws(
      () => app.tools.collectParticipants(context),
      /berubah atau tertutup/,
    );
    app.dom.window.close();
  }
});

test("memilih scroll container di daftar peserta", () => {
  const app = page(
    `<div role="dialog" aria-label="Participants"><div id="scroll" style="overflow-y:auto">${row("+6281111111111")}</div></div>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  assert.equal(context.scrollElement.id, "scroll");
  app.dom.window.close();
});

test("menolak pratinjau Info grup yang masih memiliki Lihat semua", () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>20 anggota</h3>${row("+6281111111111")}<button>Lihat semua</button></section></aside>`,
  );
  assert.throws(
    () => app.tools.findParticipantContext(app.document),
    /masih berupa pratinjau/,
  );
  app.dom.window.close();
});

test("lima nama dari diagnosis tidak dianggap daftar lengkap; berbagai label jumlah dikenali", async () => {
  for (const label of [
    "Lihat semua (70 lainnya)",
    "Lihat semua (75 anggota)",
    "View all (70 more)",
    "See all 75 participants",
    "Show all (75)",
    "Lihat 70 lainnya",
    "Lihat 70 anggota lainnya",
    "Lihatsemua (70 lainnya)",
    "Viewall (70 more)",
  ]) {
    const app = page(
      `<aside role="dialog"><header>Info grup</header><section><h3>Media</h3><button id="media">Lihat semua</button></section><section><h3>75 anggota</h3><div id="preview">${Array.from({ length: 5 }, (_, i) => `<div role="listitem" data-testid="list-item-${i + 1}"><div role="button"><div data-testid="cell-frame-container"><div></div><div><span dir="auto" title="~Nama ${i}">~Nama ${i}</span></div></div></div></div>`).join("")}</div></section><button id="members">${label}</button></aside>`,
    );
    const scroll = app.document.querySelector("#preview").parentElement;
    // The count and rows can have their own drawer wrapper beneath Info grup.
    scroll.setAttribute("data-testid", "drawer-right");
    Object.defineProperties(scroll, {
      clientHeight: { value: 624 },
      scrollHeight: { value: 624 },
    });
    let mediaClicked = false;
    app.document.querySelector("#media").onclick = () => {
      mediaClicked = true;
    };
    app.document.querySelector("#members").onclick = () => {
      // The preview stays mounted; a portal dialog is added elsewhere.
      const dialog = app.document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-label", "Participants");
      dialog.innerHTML = `<h2>75 members</h2>${row("+6281111111111", "A")}<span>Group admin</span>`;
      app.document.body.append(dialog);
    };
    try {
      assert.throws(
        () => app.tools.findParticipantContext(app.document),
        /pratinjau/,
      );
      const context = app.tools.findParticipantContext(app.document, {
        allowPreview: true,
      });
      assert.equal(context.expectedCount, 75);
      assert.equal(context.isPreview, true);
      assert.equal(app.tools.collectParticipantEntries(context).length, 5);
      const diagnosis = app.tools.describeParticipantContext(context);
      assert.equal(diagnosis.expansionControls, 1, label);
      const expanded = await app.tools.openFullParticipantList(context);
      assert.equal(expanded.isPreview, false);
      assert.equal(expanded.root.getAttribute("aria-label"), "Participants");
      assert.equal(
        app.tools.collectParticipantEntries(expanded)[0].phone,
        "+6281111111111",
      );
      assert.equal(mediaClicked, false);
    } finally {
      app.dom.window.close();
    }
  }
});

test("pratinjau tanpa tombol lengkap memberi instruksi; grup kecil sungguhan tetap diterima", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("Nama satu")}</section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    assert.equal(preview.isPreview, true);
    await assert.rejects(
      app.tools.openFullParticipantList(preview),
      /baru menampilkan 1 dari 75/,
    );
    app.document.querySelector("h3").textContent = "1 anggota";
    const small = app.tools.findParticipantContext(app.document);
    assert.equal(small.isPreview, false);
  } finally {
    app.dom.window.close();
  }
});

test("diagnosis 9/370: gulir Info luar bukan daftar lengkap; temukan footer anggota yang baru dimuat", async () => {
  const previewRows = Array.from({ length: 9 }, (_, i) =>
    diagnosedRow("", {
      name:
        i < 8
          ? `+628210000${String(i + 1).padStart(4, "0")}`
          : "Kontak tersimpan",
      badge: i < 4 ? '<div data-testid="group-admin-marker"></div>' : "",
    }),
  ).join("");
  const app = page(
    `<aside><header>Info grup</header><div id="info-scroll" style="overflow-y:auto"><section><h3>Media</h3><button id="media">Lihat semua</button></section><section id="preview" data-testid="drawer-right"><h3>370 anggota</h3><div>${previewRows}</div></section><section><h3>Keluar dari grup</h3></section></div></aside>`,
  );
  try {
    const scroll = app.document.getElementById("info-scroll");
    Object.defineProperties(scroll, {
      clientHeight: { value: 903 },
      scrollHeight: { value: 2338 },
    });
    let clicks = 0,
      mediaClicks = 0;
    app.document.getElementById("media").onclick = () => mediaClicks++;
    scroll.addEventListener("scroll", () => {
      if (scroll.scrollTop < 700 || app.document.getElementById("members-all"))
        return;
      const button = app.document.createElement("button");
      button.id = "members-all";
      button.innerHTML =
        "<span>Lihat</span><span>semua</span><span> (361 lainnya)</span>";
      app.document.getElementById("preview").after(button);
      button.onclick = () => {
        clicks++;
        app.document.querySelector("aside").hidden = true;
        const full = app.document.createElement("div");
        full.setAttribute("role", "dialog");
        full.setAttribute("aria-label", "Participants");
        full.innerHTML = `<h2>370 members</h2><div id="full-scroll">${row("+6282100000001")}${row("+6282100000002")}</div>`;
        app.document.body.append(full);
        Object.defineProperties(full.querySelector("#full-scroll"), {
          clientHeight: { value: 400 },
          scrollHeight: { value: 37000 },
        });
      };
    });
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const diagnosis = app.tools.describeParticipantContext(preview);
    assert.equal(diagnosis.renderedRows, 9);
    assert.equal(diagnosis.visiblePhones, 8);
    assert.equal(diagnosis.visibleAdmins, 4);
    assert.equal(diagnosis.expectedCount, 370);
    assert.equal(diagnosis.expansionControls, 0);
    assert.equal(preview.scrollElement, scroll);
    assert.equal(preview.scrollScope, "outer_panel");
    assert.equal(preview.isPreview, true);
    const expanded = await app.tools.openFullParticipantList(preview);
    assert.equal(expanded.isPreview, false);
    assert.equal(expanded.scrollElement.id, "full-scroll");
    assert.equal(expanded.expectedCount, 370);
    assert.equal(
      clicks,
      1,
      "Pratinjau bertingkat tidak dipakai sebagai daftar yang sudah terbuka",
    );
    assert.equal(mediaClicks, 0);
    const transition =
      app.tools.describeParticipantContext(expanded).transition;
    assert.ok(transition.discoveryPasses >= 2);
    assert.equal(transition.recognizedExisting, false);
  } finally {
    app.dom.window.close();
  }
});

test("daftar virtual anggota di dalam bagian Info tetap dapat dipindai tanpa ekspansi", () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>370 anggota</h3><div id="members" style="overflow-y:auto">${row("+6281111111111")}${row("+6282222222222")}</div></section></aside>`,
  );
  try {
    Object.defineProperties(app.document.getElementById("members"), {
      clientHeight: { value: 400 },
      scrollHeight: { value: 37000 },
    });
    const context = app.tools.findParticipantContext(app.document);
    assert.equal(context.isPreview, false);
    assert.equal(context.scrollScope, "participants");
    assert.equal(context.scrollElement.id, "members");
  } finally {
    app.dom.window.close();
  }
});

test("pemindaian baru menyegarkan cache panel tanpa judul dan melepasnya ketika DOM dipakai akun/grup lain", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("+6281111111111")}<button id="all">Lihat semua</button></section></aside>`,
  );
  try {
    app.document.getElementById("all").onclick = () => {
      app.document.querySelector("aside").hidden = true;
      const full = app.document.createElement("div");
      full.id = "reused-panel";
      full.innerHTML = `<div id="members">${row("+6281111111111")}${row("+6282222222222")}</div>`;
      app.document.body.append(full);
      Object.defineProperties(full.querySelector("#members"), {
        clientHeight: { value: 400 },
        scrollHeight: { value: 7500 },
      });
    };
    const old = await app.tools.openFullParticipantList(
      app.tools.findParticipantContext(app.document, { allowPreview: true }),
    );
    app.tools.beginParticipantScan(app.document);
    const refreshed = app.tools.findParticipantContext(app.document);
    assert.notEqual(refreshed, old);
    assert.equal(refreshed.root, old.root);
    assert.equal(refreshed.expectedCount, 75);
    assert.equal(
      app.tools.describeParticipantContext(refreshed).transition,
      null,
    );
    const title = app.document.querySelector("#main header span");
    title.title = title.textContent = "Grup akun baru";
    old.root.innerHTML = `<header>Info grup</header><div id="info-scroll" style="overflow-y:auto"><section><h3>370 anggota</h3>${row("+6283333333333")}</section></div>`;
    Object.defineProperties(old.root.querySelector("#info-scroll"), {
      clientHeight: { value: 903 },
      scrollHeight: { value: 2338 },
    });
    app.tools.beginParticipantScan(app.document);
    const next = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    assert.equal(next.groupName, "Grup akun baru");
    assert.equal(next.expectedCount, 370);
    assert.equal(next.isPreview, true);
    assert.equal(
      app.tools.collectParticipantEntries(next)[0].phone,
      "+6283333333333",
    );
  } finally {
    app.dom.window.close();
  }
});

test("drawer anggota tanpa role dialog mengalahkan pratinjau yang masih terpasang", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>240 anggota</h3>${row("Nama awal")}<button id="all">Lihat semua (239 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    app.document.querySelector("#all").onclick = () => {
      const drawer = app.document.createElement("div");
      drawer.dataset.testid = "drawer-right";
      drawer.innerHTML = `<header><h2>Participants</h2><div>240 members</div></header><div style="overflow-y:auto">${row("+6281111111111", "Budi")}</div>`;
      app.document.body.append(drawer);
    };
    const expanded = await app.tools.openFullParticipantList(preview);
    assert.equal(expanded.isPreview, false);
    assert.equal(expanded.expectedCount, 240);
    assert.equal(expanded.root.getAttribute("data-testid"), "drawer-right");
    assert.equal(
      app.tools.collectParticipantEntries(expanded)[0].phone,
      "+6281111111111",
    );
  } finally {
    app.dom.window.close();
  }
});

test("panel lengkap tanpa judul/role dikenali sesudah klik, dengan pratinjau lama tetap terpasang", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${diagnosedRow("<span>+6281111111111</span>")}<button id="all">Lihat semua (74 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    app.document.getElementById("all").onclick = () => {
      app.document.getElementById("main").setAttribute("aria-hidden", "true");
      app.document.getElementById("main").setAttribute("inert", "");
      const panel = app.document.createElement("div");
      panel.id = "unlabelled";
      panel.innerHTML =
        '<div>Cari nama atau nomor</div><div class="scroller">' +
        diagnosedRow("<span>+6281111111111</span>") +
        diagnosedRow("<span>+6282222222222</span>") +
        "</div>";
      app.document.body.append(panel);
      Object.defineProperties(panel.querySelector(".scroller"), {
        clientHeight: { value: 100 },
        scrollHeight: { value: 1000 },
      });
    };
    const expanded = await app.tools.openFullParticipantList(preview);
    assert.equal(expanded.root.id, "unlabelled");
    assert.equal(expanded.expectedCount, 75);
    assert.equal(expanded.isPreview, false);
    assert.equal(app.tools.collectParticipantEntries(expanded).length, 2);
    assert.equal(app.tools.findParticipantContext(app.document), expanded);
    assert.equal(
      app.tools.describeParticipantContext(expanded).transition
        .recognizedAfterClick,
      true,
    );
  } finally {
    app.dom.window.close();
  }
});

test("panel tanpa judul tidak dipercaya tanpa transisi daftar anggota yang terverifikasi", () => {
  const app = page(
    `<div>${diagnosedRow("<span>+6281111111111</span>")}${diagnosedRow("<span>+6282222222222</span>")}</div>`,
  );
  try {
    assert.throws(
      () => app.tools.findParticipantContext(app.document),
      /Buka grup/,
    );
  } finally {
    app.dom.window.close();
  }
});

test("daftar yang sudah terbuka dipakai melalui kecocokan nomor tanpa klik ulang", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("+6281111111111")}${row("+6282222222222")}<button id="all">Lihat semua (73 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const panel = app.document.createElement("div");
    panel.id = "existing";
    panel.innerHTML = `${diagnosedRow("<span>+6281111111111</span>")}${diagnosedRow("<span>+6282222222222</span>")}`;
    app.document.body.append(panel);
    Object.defineProperties(panel, {
      clientHeight: { value: 100 },
      scrollHeight: { value: 1000 },
    });
    let clicks = 0;
    app.document.getElementById("all").onclick = () => {
      clicks++;
    };
    const expanded = await app.tools.openFullParticipantList(preview);
    assert.equal(expanded.root.id, "existing");
    assert.equal(clicks, 0);
    assert.equal(
      app.tools.describeParticipantContext(expanded).transition
        .recognizedExisting,
      true,
    );
  } finally {
    app.dom.window.close();
  }
});

test("ekspansi di tempat mempertahankan node lama dan menerima area gulir baru", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3><div id="members">${row("+6281111111111")}${row("+6282222222222")}</div><button id="all">Lihat semua (73 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const originalRow = app.document.querySelector("#members [role=listitem]");
    app.document.getElementById("all").onclick = () => {
      Object.defineProperties(app.document.getElementById("members"), {
        clientHeight: { value: 100 },
        scrollHeight: { value: 1000 },
      });
    };
    const expanded = await app.tools.openFullParticipantList(preview);
    assert.equal(expanded.isPreview, false);
    assert.equal(expanded.scrollElement.id, "members");
    assert.equal(
      app.tools.collectParticipantEntries(expanded)[0].element,
      originalRow,
    );
  } finally {
    app.dom.window.close();
  }
});

test("panel baru pada chat atau info kontak tidak dipakai sebagai daftar anggota", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("Nama")}<button id="all">Lihat semua (74 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    app.document.getElementById("all").onclick = () => {
      const panel = app.document.createElement("div");
      panel.innerHTML = `<h2>Info kontak</h2>${diagnosedRow("<span>+6281111111111</span>")}${diagnosedRow("<span>+6282222222222</span>")}`;
      app.document.body.append(panel);
      Object.defineProperties(panel, {
        clientHeight: { value: 100 },
        scrollHeight: { value: 1000 },
      });
    };
    await assert.rejects(
      app.tools.openFullParticipantList(preview, { timeoutMs: 150 }),
      /belum dikenali/,
    );
  } finally {
    app.dom.window.close();
  }
});

test("daftar lain yang sudah ada tidak dipakai hanya karena memiliki area gulir", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("+6281111111111")}<button>Lihat semua (74 lainnya)</button></section></aside>`,
  );
  try {
    const preview = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const other = app.document.createElement("div");
    other.innerHTML = `${diagnosedRow("<span>+6283333333333</span>")}${diagnosedRow("<span>+6284444444444</span>")}`;
    app.document.body.append(other);
    Object.defineProperties(other, {
      clientHeight: { value: 100 },
      scrollHeight: { value: 1000 },
    });
    await assert.rejects(
      app.tools.openFullParticipantList(preview, { timeoutMs: 150 }),
      /belum dikenali/,
    );
  } finally {
    app.dom.window.close();
  }
});

test("Lihat semua sebelum bagian anggota dan sesudah heading Media tidak dipilih", () => {
  const app = page(
    `<aside><header>Info grup</header><button id="before">Lihat semua</button><h3>75 anggota</h3>${row("Nama awal")}<button id="members">Lihat semua (74 lainnya)</button><h3>Media</h3><button id="after">Lihat semua</button></aside>`,
  );
  try {
    const context = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    let selected = "";
    for (const id of ["before", "members", "after"])
      app.document.getElementById(id).onclick = () => {
        selected = id;
      };
    assert.equal(
      app.tools.describeParticipantContext(context).expansionControls,
      1,
    );
    assert.equal(app.tools.expandParticipantList(context), true);
    assert.equal(selected, "members");
  } finally {
    app.dom.window.close();
  }
});

test("ekspansi mendukung penggantian panel dan pembatalan tanpa menangkap data pratinjau", async () => {
  const app = page(
    `<aside><header>Info grup</header><section><h3>75 anggota</h3>${row("Nama satu")}<button id="all">Lihat semua (75)</button></section></aside>`,
  );
  try {
    const context = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    const controller = new app.dom.window.AbortController();
    controller.abort();
    let clicks = 0;
    app.document.querySelector("#all").onclick = () => {
      clicks++;
      app.document.querySelector("aside").outerHTML =
        `<aside role="dialog" aria-label="Participants">${row("+6281111111111")}</aside>`;
    };
    await assert.rejects(
      app.tools.openFullParticipantList(context, { signal: controller.signal }),
      { name: "AbortError" },
    );
    assert.equal(clicks, 0);
    const expanded = await app.tools.openFullParticipantList(context);
    assert.equal(clicks, 1);
    assert.equal(app.tools.isContextValid(expanded), true);
  } finally {
    app.dom.window.close();
  }
});

test("indikator loading hanya berlaku dalam panel peserta dan harus tampil", () => {
  const app = page(
    `<div role="progressbar"></div><div role="dialog" aria-label="Participants">${row("+6281111111111")}<div role="progressbar" hidden></div></div>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  assert.equal(app.tools.isParticipantLoading(context), false);
  app.document.querySelector('[role="dialog"] [role="progressbar"]').hidden =
    false;
  assert.equal(app.tools.isParticipantLoading(context), true);
  app.dom.window.close();
});

test("badge admin dibaca terpisah dari nama kontak dan status About", () => {
  const app = page(
    `<div role="dialog" aria-label="Participants"><div role="listitem" aria-posinset="1"><span dir="auto" title="Admin">Admin</span></div><div role="listitem" aria-posinset="2"><span dir="auto" title="Budi">Budi</span><span>Admin grup</span></div><div role="listitem" aria-posinset="3"><span dir="auto" title="Sari">Sari</span><div data-testid="cell-frame-secondary"><span>Group admin</span></div></div></div>`,
  );
  const entries = app.tools.collectParticipantEntries(
    app.tools.findParticipantContext(app.document),
  );
  assert.equal(entries.length, 3);
  assert.equal(entries[0].role, "Member");
  assert.equal(entries[1].role, "Admin");
  assert.equal(entries[2].role, "Member");
  assert.notEqual(entries[0].key, entries[1].key);
  app.dom.window.close();
});

test("label grup palsu di daftar chat tidak dijadikan sumber anggota", () => {
  const app = page(
    `<div id="pane-side"><div><h2>Info grup</h2><h3>Participants</h3>${row("+6281111111111")}</div></div>`,
  );
  assert.throws(
    () => app.tools.findParticipantContext(app.document),
    /Buka grup/,
  );
  app.dom.window.close();
});

test("pemulihan daftar memilih Lihat semua anggota, bukan media", () => {
  const app = page(
    `<div role="dialog" aria-label="Participants">${row("+6281111111111")}</div>`,
  );
  const context = app.tools.findParticipantContext(app.document);
  app.document.querySelector('[role="dialog"]').remove();
  const panel = app.document.createElement("aside");
  panel.innerHTML = `<h2>Info grup</h2><section><h3>Media</h3><button id="mediaAll">Lihat semua</button></section><section><h3>20 anggota</h3>${row("+6281111111111")}<button id="membersAll">Lihat semua</button></section>`;
  app.document.body.append(panel);
  let selected = "";
  panel.querySelector("#mediaAll").onclick = () => {
    selected = "media";
  };
  panel.querySelector("#membersAll").onclick = () => {
    selected = "members";
  };
  assert.equal(app.tools.expandParticipantList(context), true);
  assert.equal(selected, "members");
  app.dom.window.close();
});

test("nomor sibling tetap terbaca saat pushname berada lebih dulu di baris", () => {
  const app = page(
    '<div role="dialog" aria-label="Participants"><h2><span>75 </span><span>members</span></h2><div role="listitem"><div data-testid="cell-frame-primary"><span dir="auto" title="~LT.THOMAS">~LT.THOMAS</span><span dir="ltr" title="+62 813-0000-1111">+62 813-0000-1111</span><span>Admin grup</span></div><div data-testid="cell-frame-secondary">+6287777777777</div></div></div>',
  );
  const context = app.tools.findParticipantContext(app.document);
  const entries = app.tools.collectParticipantEntries(context);
  assert.equal(context.expectedCount, 75);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, "LT.THOMAS");
  assert.equal(entries[0].phone, "+6281300001111");
  assert.equal(entries[0].role, "Admin");
  const diagnostic = JSON.stringify(
    app.tools.describeParticipantContext(context),
  );
  assert.ok(!diagnostic.includes("THOMAS"));
  assert.ok(!diagnostic.includes("6281300001111"));
  app.dom.window.close();
});

test("baris generik mencakup tombol pushname, nomor, serta badge sibling", () => {
  const app = page(
    '<div role="dialog" aria-label="Participants"><div role="list"><div class="person"><div><div role="button"><span dir="auto" title="~Alfhy">~Alfhy</span></div><span dir="ltr" title="+62 812-3456-7890">+62 812-3456-7890</span></div><span>Group admin</span></div><div class="person"><div><div role="button"><span dir="auto" title="~M.Usamah">~M.Usamah</span></div><span dir="ltr">+62 812-3456-7891</span></div></div></div></div>',
  );
  const entries = app.tools.collectParticipantEntries(
    app.tools.findParticipantContext(app.document),
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0].element.className, "person");
  assert.equal(entries[0].phone, "+6281234567890");
  assert.equal(entries[0].role, "Admin");
  assert.equal(entries[1].phone, "+6281234567891");
  app.dom.window.close();
});

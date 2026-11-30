const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

const member = (index) =>
  `<div role="listitem"><div data-testid="cell-frame-title"><span title="+62812000000${index}">+62812000000${index}</span></div></div>`;

function page(markup) {
  const dom = new JSDOM(
    `<div id="main"><header><span title="Grup Adaptif">Grup Adaptif</span></header><div role="log">${member(99)}</div></div>` +
      markup,
    { url: "https://web.whatsapp.com/", runScripts: "outside-only" },
  );
  for (const script of ["phone", "participants"])
    dom.window.eval(readFileSync(`extension/lib/${script}.js`, "utf8"));
  return { dom, document: dom.window.document, tools: dom.window.WAGroupTools };
}

function size(element, height, total) {
  Object.defineProperties(element, {
    clientHeight: { configurable: true, get: () => height },
    scrollHeight: { configurable: true, get: () => total },
  });
}

test("pemilihan gulir memakai isi anggota, bukan posisi/ukuran panel atau baris pertama", () => {
  for (const height of [19, 73, 360, 1600]) {
    const app = page(
      `<aside role="dialog" aria-label="Participants" style="position:absolute;left:-230px;top:800px;overflow-y:auto">${member(1)}<div id="nested" style="overflow-y:auto">${member(2)}${member(3)}${member(4)}</div></aside>`,
    );
    try {
      const panel = app.document.querySelector("aside");
      const nested = app.document.getElementById("nested");
      size(panel, height * 2, height * 8);
      size(nested, height, height * 20);
      const context = app.tools.findParticipantContext(app.document);
      assert.equal(context.scrollElement, nested);
      assert.equal(app.tools.collectParticipantEntries(context).length, 4);
      const diagnosis = app.tools.describeParticipantContext(context);
      assert.equal(diagnosis.scroll.height, height);
      assert.ok(diagnosis.scrollDiscovery.candidates.length >= 2);
      assert.equal(diagnosis.scrollDiscovery.candidates[0].selected, true);
      assert.equal(JSON.stringify(diagnosis).includes("+62812"), false);
    } finally {
      app.dom.window.close();
    }
  }
});

test("gulir tersembunyi dapat diprogram, clip dilewati, dan alternatif tetap dalam panel terverifikasi", () => {
  const app = page(
    `<div id="outside" style="overflow-y:auto"><aside role="dialog" aria-label="Participants" style="overflow-y:auto"><div id="clip" style="overflow-y:clip"><div id="hidden" style="overflow-y:hidden">${member(1)}${member(2)}</div></div></aside></div>`,
  );
  try {
    const panel = app.document.querySelector("aside");
    const hidden = app.document.getElementById("hidden");
    for (const node of [
      panel,
      hidden,
      app.document.getElementById("outside"),
      app.document.getElementById("clip"),
    ])
      size(node, 40, 800);
    const context = app.tools.findParticipantContext(app.document);
    assert.equal(context.scrollElement, hidden);
    const alternative = app.tools.refreshParticipantContext(context, {
      avoidScrollElements: new Set([hidden]),
    });
    assert.equal(alternative.scrollElement, panel);
    assert.equal(
      app.tools.refreshParticipantContext(alternative, {
        avoidScrollElements: [hidden, panel],
      }),
      null,
    );
    assert.equal(
      app.tools
        .describeParticipantContext(context)
        .scrollDiscovery.candidates.some(
          (candidate) => candidate.overflowY === "clip",
        ),
      false,
    );
  } finally {
    app.dom.window.close();
  }
});

test("panel/scroll diganti saat resize dapat diambil ulang dalam grup yang sama", () => {
  const app = page(
    `<aside role="dialog" aria-label="Participants 200"><div id="first" style="overflow-y:auto">${member(1)}${member(2)}</div></aside>`,
  );
  try {
    size(app.document.getElementById("first"), 500, 5000);
    const context = app.tools.findParticipantContext(app.document);
    app.document.querySelector("aside").outerHTML =
      `<div role="dialog" aria-label="Participants 200" style="transform:translate(800px, -100px)"><div id="replacement" style="overflow-y:auto">${member(3)}${member(4)}</div></div>`;
    size(app.document.getElementById("replacement"), 22, 6000);
    assert.equal(app.tools.isContextValid(context), false);
    const refreshed = app.tools.refreshParticipantContext(context);
    assert.ok(refreshed);
    assert.equal(refreshed.scrollElement.id, "replacement");
    assert.equal(refreshed.expectedCount, 200);
    assert.deepEqual(
      Array.from(
        app.tools.collectParticipantEntries(refreshed),
        (entry) => entry.phone,
      ),
      ["+628120000003", "+628120000004"],
    );
    app.document
      .querySelector("#main header span")
      .setAttribute("title", "Grup Lain");
    assert.equal(app.tools.refreshParticipantContext(refreshed), null);
  } finally {
    app.dom.window.close();
  }
});

test("pratinjau Info tetap pratinjau ketika panel luar besar dapat digulir", () => {
  const app = page(
    `<aside style="overflow-y:auto"><header>Info grup</header><div><section><h3>370 anggota</h3>${member(1)}${member(2)}</section><section><h3>Media</h3><div style="overflow-y:auto" id="media">${member(98)}</div></section></div></aside>`,
  );
  try {
    size(app.document.querySelector("aside"), 903, 2338);
    size(app.document.getElementById("media"), 100, 10000);
    const context = app.tools.findParticipantContext(app.document, {
      allowPreview: true,
    });
    assert.equal(context.scrollScope, "outer_panel");
    assert.equal(context.isPreview, true);
    assert.equal(context.scrollElement.tagName, "ASIDE");
    assert.equal(app.tools.collectParticipantEntries(context).length, 2);
    app.document.querySelector("aside").remove();
    assert.equal(app.tools.refreshParticipantContext(context), null);
  } finally {
    app.dom.window.close();
  }
});

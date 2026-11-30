const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

function app({
  phone = "+6281234567890",
  profileName = "Budi",
  includeAbout = true,
} = {}) {
  const dom = new JSDOM(
    `<div id="main"><header><span title="Grup A" dir="auto">Grup A</span></header></div><div role="dialog" aria-label="Participants" id="members"><h2>Participants</h2><div role="listitem" aria-posinset="1" id="person"><div data-testid="cell-frame-title"><span dir="auto" title="Budi">Budi</span></div><span>Group admin</span></div></div>`,
    { url: "https://web.whatsapp.com/", runScripts: "outside-only" },
  );
  const { window } = dom,
    { document } = window;
  for (const file of ["phone.js", "participants.js", "contact-info.js"])
    window.eval(readFileSync("extension/lib/" + file, "utf8"));
  let clicks = 0;
  document.querySelector("#person").addEventListener("click", () => {
    clicks++;
    const menu = document.createElement("div");
    menu.role = "menu";
    const view = document.createElement("button");
    view.role = "menuitem";
    view.textContent = "View Budi";
    view.addEventListener("click", () => {
      menu.remove();
      document.querySelector("#members").hidden = true;
      const panel = document.createElement("aside");
      panel.dataset.testid = "contact-info-drawer";
      panel.innerHTML = `<header><h1>Contact info</h1><button aria-label="Back">Back</button></header><section data-testid="contact-info-header"><h2 data-testid="contact-info-name">${profileName}</h2>${phone ? `<span data-testid="contact-info-phone">${phone}</span>` : ""}</section>${includeAbout ? '<section data-testid="contact-about"><h3>About</h3><span>+6287777777777</span></section>' : ""}`;
      panel.querySelector("button").addEventListener("click", () => {
        panel.remove();
        document.querySelector("#members").hidden = false;
      });
      document.body.append(panel);
    });
    menu.append(view);
    document.body.append(menu);
  });
  const tools = window.WAGroupTools;
  const context = tools.findParticipantContext(document);
  const entry = tools.collectParticipantEntries(context)[0];
  return { dom, tools, context, entry, document, clickCount: () => clicks };
}

test("membaca nomor tersimpan dari profil yang dibuka lewat baris asal", async () => {
  for (const profileName of ["Budi", "~Budi"]) {
    const a = app({ profileName });
    assert.equal(a.entry.role, "Admin");
    assert.equal(a.entry.phone, "");
    const result = await a.tools.resolveParticipantPhone(a.context, a.entry, {
      timeoutMs: 80,
    });
    assert.equal(result.phone, "+6281234567890");
    assert.equal(a.tools.isContextValid(result.context), true);
    assert.equal(a.document.querySelector("aside"), null);
    assert.equal(a.clickCount(), 1);
    a.dom.window.close();
  }
});

test("nomor dalam About dan profil dengan nama berbeda tidak dipasangkan", async () => {
  for (const options of [{ phone: "" }, { profileName: "Kontak lain" }]) {
    const a = app(options);
    const result = await a.tools.resolveParticipantPhone(a.context, a.entry, {
      timeoutMs: 80,
    });
    assert.equal(result.phone, null);
    assert.equal(a.tools.isContextValid(result.context), true);
    a.dom.window.close();
  }
});

test("pembatalan saat lookup mengembalikan daftar sebelum selesai", async () => {
  const a = app({ phone: "" });
  const controller = new a.dom.window.AbortController();
  const promise = a.tools.resolveParticipantPhone(a.context, a.entry, {
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(promise, (error) => error.name === "AbortError");
  assert.equal(a.document.querySelector("aside"), null);
  assert.equal(a.document.querySelector("#members").hidden, false);
  a.dom.window.close();
});

test("baris yang berubah tidak diklik kembali berdasarkan nama", async () => {
  const a = app();
  a.document.querySelector("#person span[title]").setAttribute("title", "Sari");
  await a.tools.resolveParticipantPhone(a.context, a.entry, { timeoutMs: 80 });
  assert.equal(a.clickCount(), 0);
  a.dom.window.close();
});

test("nomor dalam atribut nama profil tidak dianggap sebagai nomor kontak", () => {
  const a = app();
  const panel = a.document.createElement("aside");
  panel.innerHTML =
    '<section><h2 data-testid="contact-info-name"><span title="+6289999999999">Budi</span></h2><span data-testid="contact-info-phone">+6281234567890</span></section>';
  a.document.body.append(panel);
  assert.equal(a.tools.readContactPhone(panel, "Budi"), "+6281234567890");
  a.dom.window.close();
});

test("menu tanpa View contact ditutup tanpa menjalankan aksi lain", async () => {
  const a = app();
  a.document.querySelector("#person").addEventListener("click", () => {
    const menu = a.document.querySelector('[role="menu"]');
    menu.querySelector("button").textContent = "Remove participant";
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") setTimeout(() => menu.remove(), 15);
    });
  });
  const result = await a.tools.resolveParticipantPhone(a.context, a.entry, {
    timeoutMs: 80,
  });
  assert.equal(result.phone, null);
  assert.equal(a.document.querySelector('[role="menu"]'), null);
  assert.equal(a.tools.isContextValid(result.context), true);
  a.dom.window.close();
});

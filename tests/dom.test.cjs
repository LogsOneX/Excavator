const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

function setup() {
  const dom = new JSDOM(
    '<div id="chat"><span>Pesan</span></div><aside><div id="scroll"><section id="members"><div role="listitem">A</div></section></div><div id="other"></div></aside>',
    { url: "https://web.whatsapp.com/", runScripts: "outside-only" },
  );
  const { window } = dom;
  const observed = [];
  const activeMutations = new Set();
  const activeResizes = new Set();
  const timers = new Set();
  const NativeObserver = window.MutationObserver;
  window.MutationObserver = class {
    constructor(callback) {
      this.native = new NativeObserver(callback);
      activeMutations.add(this);
    }
    observe(element, options) {
      observed.push({ element, options });
      this.native.observe(element, options);
    }
    disconnect() {
      this.native.disconnect();
      activeMutations.delete(this);
    }
  };
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      activeResizes.add(this);
    }
    observe() {}
    disconnect() {
      activeResizes.delete(this);
    }
  };
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeClearTimeout = window.clearTimeout.bind(window);
  window.setTimeout = (callback, duration) => {
    const timer = nativeSetTimeout(() => {
      timers.delete(timer);
      callback();
    }, duration);
    timers.add(timer);
    return timer;
  };
  window.clearTimeout = (timer) => {
    timers.delete(timer);
    nativeClearTimeout(timer);
  };
  let valid = true;
  let loading = false;
  window.WAGroupTools = {
    isContextValid: () => valid,
    isParticipantLoading: () => loading,
  };
  window.eval(readFileSync("extension/lib/dom.js", "utf8"));
  const root = window.document.getElementById("members");
  const scroll = window.document.getElementById("scroll");
  const context = { root, scrollElement: scroll };
  const listeners = new Set();
  for (const [target, type] of [
    [window, "resize"],
    [scroll, "scroll"],
  ]) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (name, handler, options) => {
      if (name === type) listeners.add(handler);
      add(name, handler, options);
    };
    target.removeEventListener = (name, handler, options) => {
      if (name === type) listeners.delete(handler);
      remove(name, handler, options);
    };
  }
  return {
    dom,
    window,
    root,
    scroll,
    context,
    tools: window.WAGroupTools,
    observed,
    setValid: (value) => (valid = value),
    setLoading: (value) => (loading = value),
    triggerResize: () => {
      for (const observer of activeResizes) observer.callback([]);
    },
    assertClean: () => {
      assert.equal(activeMutations.size, 0, "MutationObserver dilepas");
      assert.equal(activeResizes.size, 0, "ResizeObserver dilepas");
      assert.equal(listeners.size, 0, "Listener scroll/resize dilepas");
      assert.equal(timers.size, 0, "Timer dilepas");
    },
  };
}

test("pengamat dipasang sebelum scroll dan menangkap render sinkron tanpa membaca ulang peserta", async () => {
  const app = setup();
  try {
    let scans = 0;
    app.tools.collectParticipantEntries = () => scans++;
    const result = await app.tools.waitForParticipantRender(app.context, {
      quietMs: 10,
      timeoutMs: 3000,
      action: () => {
        app.scroll.dispatchEvent(new app.window.Event("scroll"));
        app.root.firstElementChild.textContent = "B";
      },
    });
    assert.equal(result.changed, true);
    assert.equal(result.timedOut, false);
    assert.equal(result.loading, false);
    assert.equal(scans, 0);
    assert.ok(result.mutations > 0);
    assert.ok(
      app.observed.every(({ element }) => !element.matches("html, body")),
    );
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("event scroll tidak dianggap render; menunggu perubahan anggota yang terlambat", async () => {
  const app = setup();
  try {
    let rendered = false;
    const result = await app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 3000,
      action: () => {
        app.scroll.dispatchEvent(new app.window.Event("scroll"));
        setTimeout(() => {
          rendered = true;
          app.root.firstElementChild.textContent = "Anggota baru";
        }, 55);
      },
    });
    assert.equal(rendered, true);
    assert.equal(result.changed, true);
    assert.equal(result.timedOut, false);
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("loading mencegah selesai dini dan metadata melaporkan loading yang tak kunjung selesai", async () => {
  const app = setup();
  try {
    app.setLoading(true);
    const wait = app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 3000,
      action: () => (app.root.firstElementChild.textContent = "Sedang memuat"),
    });
    setTimeout(() => {
      app.setLoading(false);
      app.root.firstElementChild.textContent = "Selesai";
    }, 40);
    const loaded = await wait;
    assert.equal(loaded.loading, false);
    assert.equal(loaded.timedOut, false);
    app.assertClean();
    app.setLoading(true);
    const timedOut = await app.tools.waitForParticipantRender(app.context, {
      quietMs: 6,
      timeoutMs: 30,
      expectMutation: false,
    });
    assert.equal(timedOut.loading, true);
    assert.equal(timedOut.timedOut, true);
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("perubahan chat di luar panel diabaikan dan tenggat menghentikan penantian tanpa render", async () => {
  const app = setup();
  try {
    const result = await app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 40,
      action: () => {
        app.window.document.getElementById("chat").textContent = "Pesan lain";
        app.window.document.getElementById("other").textContent = "Sidebar";
        app.scroll.append(app.window.document.createElement("hr"));
      },
    });
    assert.equal(result.changed, false);
    assert.equal(result.timedOut, true);
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("pembatalan dan pergantian konteks melepaskan seluruh pengamat, listener, dan timer", async () => {
  const app = setup();
  try {
    const controller = new app.window.AbortController();
    const aborted = app.tools.waitForParticipantRender(app.context, {
      signal: controller.signal,
      quietMs: 8,
      timeoutMs: 3000,
      expectMutation: true,
    });
    controller.abort();
    await assert.rejects(aborted, { name: "AbortError" });
    app.assertClean();
    const replaced = app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 3000,
      action: () =>
        app.root.replaceWith(app.window.document.createElement("section")),
    });
    await assert.rejects(replaced, { name: "ParticipantContextError" });
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("resize menunda quiescence tetapi bukan bukti anggota baru; pemeriksaan run lama tetap membatalkan", async () => {
  const app = setup();
  try {
    const result = await app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 3000,
      expectMutation: false,
      action: () => {
        app.triggerResize();
        app.window.dispatchEvent(new app.window.Event("resize"));
      },
    });
    assert.equal(result.resized, true);
    assert.equal(result.changed, false);
    assert.equal(result.timedOut, false);
    app.assertClean();
    let current = true;
    const stale = app.tools.waitForParticipantRender(app.context, {
      quietMs: 8,
      timeoutMs: 3000,
      isCurrent: () => current,
      action: () => (current = false),
    });
    await assert.rejects(stale, { name: "AbortError" });
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

function geometry(element, top, height) {
  element.getBoundingClientRect = () => ({ top, bottom: top + height, height });
}

test("langkah gulir menyesuaikan viewport kecil dan tinggi baris tanpa minimum 80 px", () => {
  const app = setup();
  try {
    Object.defineProperty(app.scroll, "clientHeight", { value: 40 });
    geometry(app.scroll, 100, 40);
    geometry(app.root.firstElementChild, 100, 90);
    const step = app.tools.participantScrollStep(app.context);
    assert.equal(step, 20);
    assert.ok(step < 40);
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

test("langkah gulir mempertahankan tumpang tindih dengan jendela baris virtual yang lebih pendek", () => {
  const app = setup();
  try {
    Object.defineProperty(app.scroll, "clientHeight", { value: 900 });
    geometry(app.scroll, 100, 900);
    app.root.innerHTML =
      '<div role="listitem"></div><div role="listitem"></div><div role="listitem"></div>';
    const heights = [70, 110, 90];
    let offset = 100;
    const entries = [...app.root.children].map((element, index) => {
      geometry(element, offset, heights[index]);
      offset += heights[index];
      return { element };
    });
    assert.equal(app.tools.participantScrollStep(app.context, entries), 175.5);
    // Only the caller's captured entries are measured when supplied.
    app.root.querySelectorAll = () => {
      throw new Error("Tidak perlu memindai DOM lagi");
    };
    assert.equal(app.tools.participantScrollStep(app.context, entries), 175.5);
    app.assertClean();
  } finally {
    app.dom.window.close();
  }
});

(() => {
  "use strict";
  const api = globalThis.browser || globalThis.chrome;
  const usesPromises = Boolean(globalThis.browser);
  const ids = [
    "connectionDot",
    "connectionLabel",
    "groupName",
    "statusBadge",
    "scanMessage",
    "scanForm",
    "countryCode",
    "startButton",
    "stopButton",
    "progressMeta",
    "notice",
    "resultCount",
    "resultStats",
    "clearButton",
    "searchInput",
    "emptyState",
    "emptyTitle",
    "emptyDescription",
    "tableContainer",
    "resultRows",
    "resultMeta",
    "csvButton",
    "txtButton",
    "copyButton",
    "diagnosticsButton",
    "phoneCount",
    "adminCount",
    "memberCount",
    "scanProgress",
    "progressFill",
    "progressText",
    "logEntries",
    "toolsToggle",
    "toolsPanel",
  ];
  const ui = Object.fromEntries(
    ids.map((id) => [id, document.getElementById(id)]),
  );
  const freshState = () => ({
    status: "idle",
    message: "",
    groupName: "",
    rows: [],
    startedAt: null,
    finishedAt: null,
    passes: 0,
    reason: "",
    expectedCount: null,
    availableGroup: null,
  });
  let state = freshState();
  let connected = false,
    initializing = true,
    busy = false,
    polling = false,
    epoch = 0,
    connectionError = false,
    renderedRowsKey = null,
    pollTimer;
  let boundTabId = null;
  let outdated = false;
  const activityKeys = new Set();
  let progressBucket = -1;

  function resetActivity() {
    ui.logEntries.replaceChildren();
    ui.logEntries.scrollTop = 0;
    activityKeys.clear();
    progressBucket = -1;
  }

  function appendLog(message, kind = "info") {
    if (!message) return;
    const previousScroll = ui.logEntries.scrollTop;
    const atBottom =
      ui.logEntries.scrollHeight -
        ui.logEntries.clientHeight -
        ui.logEntries.scrollTop <
      18;
    const entry = document.createElement("div");
    const time = document.createElement("time");
    const copy = document.createElement("span");
    const now = new Date();
    entry.className = "log-entry";
    entry.dataset.kind = kind;
    time.className = "log-time";
    time.dateTime = now.toISOString();
    time.textContent = now.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    copy.className = "log-copy";
    copy.textContent = message;
    entry.append(time, copy);
    ui.logEntries.append(entry);
    let removedHeight = 0;
    while (ui.logEntries.children.length > 100) {
      const oldest = ui.logEntries.firstElementChild;
      removedHeight += oldest.getBoundingClientRect().height;
      oldest.remove();
    }
    if (atBottom) ui.logEntries.scrollTop = ui.logEntries.scrollHeight;
    else ui.logEntries.scrollTop = Math.max(0, previousScroll - removedHeight);
  }

  function expectedTotal() {
    const expected =
      state.expectedCount ||
      (state.status === "idle" ? state.availableGroup?.expectedCount : null);
    return Number.isSafeInteger(expected) && expected > 0 ? expected : null;
  }

  function activityPhase() {
    if (state.status === "idle") return "Siap memindai anggota grup.";
    if (state.status !== "running")
      return (
        state.message ||
        {
          stopping: "Menghentikan pemindaian…",
          complete: "Pemindaian selesai.",
          stopped: "Pemindaian dihentikan. Hasil sementara dapat diunduh.",
          partial: "Pemindaian belum lengkap. Hasil sementara dapat diunduh.",
          error: "Pemindaian perlu diperiksa.",
        }[state.status]
      );
    if (state.expansion === "opening") return "Membuka daftar semua anggota…";
    if (/^Membaca Info kontak:/u.test(state.message))
      return "Membaca Info kontak untuk melengkapi nomor tersimpan…";
    if (
      /^(?:Menunggu WhatsApp|Memeriksa|Mengganti area gulir)/u.test(
        state.message,
      )
    )
      return state.message;
    return "Menelusuri daftar anggota secara otomatis…";
  }

  function recordActivity() {
    const phase = activityPhase();
    const key = JSON.stringify([state.status, phase]);
    if (!activityKeys.has(key)) {
      activityKeys.add(key);
      appendLog(
        phase,
        state.status === "complete"
          ? "success"
          : ["error", "partial"].includes(state.status)
            ? "error"
            : "info",
      );
    }
    if (state.status !== "running") return;
    const total = expectedTotal();
    const bucket = total
      ? Math.floor((state.rows.length / total) * 10)
      : Math.floor(state.rows.length / 25);
    if (bucket > progressBucket) {
      const hadProgress = progressBucket >= 0;
      progressBucket = bucket;
      if (bucket && hadProgress) {
        const known = state.rows.filter((row) => row.phone).length;
        appendLog(
          `${state.rows.length.toLocaleString("id-ID")}${total ? " / " + total.toLocaleString("id-ID") : ""} anggota · ${known.toLocaleString("id-ID")} nomor terbaca.`,
        );
      }
    }
  }

  function setToolsOpen(open, restoreFocus = false) {
    ui.toolsPanel.hidden = !open;
    ui.toolsToggle.setAttribute("aria-expanded", String(open));
    if (!open && restoreFocus) ui.toolsToggle.focus();
  }

  function callApi(target, method, ...args) {
    if (usesPromises) return Promise.resolve(target[method](...args));
    return new Promise((resolve, reject) =>
      target[method](...args, (result) => {
        const error = api.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(result);
      }),
    );
  }

  function showNotice(message, isError = false) {
    ui.notice.textContent = message || "";
    ui.notice.hidden = !message;
    ui.notice.classList.toggle("error", isError);
    ui.notice.setAttribute("role", isError ? "alert" : "status");
  }

  async function activeWhatsAppTab() {
    const tabs = await callApi(api.tabs, "query", {
      active: true,
      currentWindow: true,
    });
    const tab = tabs[0];
    let matches = false;
    try {
      matches = new URL(tab?.url || "").origin === "https://web.whatsapp.com";
    } catch {
      /* Restricted browser page. */
    }
    connected = Boolean(matches && Number.isInteger(tab?.id));
    renderConnection();
    if (!connected)
      throw new Error(
        "Buka WhatsApp Web di tab aktif, lalu buka grup dan daftar anggotanya.",
      );
    if (boundTabId !== null && boundTabId !== tab.id) {
      state = freshState();
      ui.searchInput.value = "";
      renderedRowsKey = null;
      resetActivity();
    }
    boundTabId = tab.id;
    return tab;
  }

  async function request(command, options) {
    const tab = await activeWhatsAppTab();
    const message = {
      type: "WA_GROUP_SCRAPER",
      command,
      ...(options ? { options } : {}),
    };
    let response;
    try {
      response = await callApi(api.tabs, "sendMessage", tab.id, message);
    } catch (error) {
      if (
        !/receiving end does not exist|could not establish connection|message port closed|no matching message handler/i.test(
          error?.message || "",
        )
      )
        throw error;
      const results = await callApi(api.scripting, "executeScript", {
        target: { tabId: tab.id },
        files: [
          "lib/phone.js",
          "lib/participants.js",
          "lib/contact-info.js",
          "lib/dom.js",
          "content.js",
        ],
      });
      if (results?.some((result) => result.error))
        throw new Error(
          "Ekstensi belum dapat membaca halaman. Muat ulang WhatsApp Web dan coba lagi.",
        );
      response = await callApi(api.tabs, "sendMessage", tab.id, message);
    }
    if (!response?.ok)
      throw new Error(
        response?.error ||
          "WhatsApp Web belum merespons. Muat ulang tab dan coba lagi.",
      );
    if (!response.state || typeof response.state !== "object")
      throw new Error("Hasil pemindaian belum tersedia. Coba lagi.");
    return command === "diagnostics" ? response.diagnostics : response.state;
  }

  function acceptState(next) {
    const previousStatus = state.status;
    if (
      (next.startedAt && next.startedAt !== state.startedAt) ||
      (next.status === "running" &&
        !["running", "stopping"].includes(previousStatus))
    )
      resetActivity();
    outdated = Boolean(
      api.runtime.getManifest &&
      next.extensionVersion !== api.runtime.getManifest().version,
    );
    if (outdated)
      showNotice(
        "Script pada tab masih versi lama. Reload ekstensi lalu refresh WhatsApp Web sebelum memindai.",
        true,
      );
    state = {
      ...freshState(),
      ...next,
      rows: Array.isArray(next.rows)
        ? next.rows
            .filter(
              (row) =>
                row &&
                typeof row.phone === "string" &&
                (row.phone === "" || /^\+[1-9]\d{7,14}$/.test(row.phone)),
            )
            .map((row) => ({
              phone: row.phone,
              name: typeof row.name === "string" ? row.name : "",
              role: row.role === "Admin" ? "Admin" : "Member",
              numberStatus:
                row.numberStatus ||
                (row.phone ? "Dari daftar" : "Belum terbaca"),
            }))
        : [],
    };
    if ((initializing || next.status === "running") && next.options) {
      ui.countryCode.value = next.options.defaultCountryCode || "62";
    }
    recordActivity();
    render();
    if (
      state.rows.length &&
      previousStatus !== state.status &&
      ["complete", "partial", "stopped", "error"].includes(state.status)
    )
      ui.tableContainer.scrollTop = 0;
  }

  function renderConnection() {
    ui.connectionDot.classList.toggle("connected", connected);
    ui.connectionLabel.textContent = connected
      ? "Terhubung ke WhatsApp Web"
      : initializing
        ? "Menghubungkan ke WhatsApp Web…"
        : "WhatsApp Web belum aktif";
  }

  function renderRows() {
    const query = ui.searchInput.value.trim().toLocaleLowerCase("id");
    const key = JSON.stringify([query, state.rows, state.status === "running"]);
    if (key === renderedRowsKey) return;
    renderedRowsKey = key;
    const filtered = state.rows.filter(
      (row) =>
        !query ||
        `${row.name} ${row.phone} ${row.role}`
          .toLocaleLowerCase("id")
          .includes(query),
    );
    const shown = filtered;
    const previousScroll = ui.tableContainer.scrollTop;
    const fragment = document.createDocumentFragment();
    for (const row of shown) {
      const tr = document.createElement("tr"),
        name = document.createElement("td"),
        phone = document.createElement("td"),
        role = document.createElement("td");
      name.textContent = name.title = row.name || "Tanpa nama";
      name.classList.toggle("unnamed", !row.name);
      phone.textContent = row.phone || "Belum terbaca";
      phone.title = row.numberStatus;
      phone.classList.toggle("unnamed", !row.phone);
      role.textContent = row.role;
      role.className = row.role === "Admin" ? "admin-role" : "member-role";
      tr.append(name, phone, role);
      fragment.append(tr);
    }
    ui.resultRows.replaceChildren(fragment);
    ui.tableContainer.scrollTop = previousScroll;
    ui.tableContainer.hidden = !shown.length;
    ui.emptyState.hidden = shown.length > 0;
    if (state.rows.length && !filtered.length) {
      ui.emptyTitle.textContent = "Tidak ada hasil yang cocok";
      ui.emptyDescription.textContent =
        "Coba nama atau potongan nomor lainnya.";
    } else if (state.status === "running") {
      ui.emptyTitle.textContent = "Sedang mencari nomor…";
      ui.emptyDescription.textContent = "Biarkan daftar anggota tetap terbuka.";
    } else if (state.status === "complete" && !state.rows.length) {
      ui.emptyTitle.textContent = "Tidak ada nomor yang ditampilkan";
      ui.emptyDescription.textContent =
        "Periksa daftar anggota di WhatsApp Web, lalu pindai ulang.";
    } else {
      ui.emptyTitle.textContent = "Daftar nomor akan muncul di sini";
      ui.emptyDescription.textContent =
        "Mulai pemindaian dari daftar anggota grup.";
    }
    const details = [];
    if (query && filtered.length)
      details.push(
        `${filtered.length.toLocaleString("id-ID")} hasil pencarian`,
      );
    if (filtered.length > shown.length)
      details.push(`${shown.length} ditampilkan`);
    if (query || filtered.length > shown.length)
      details.push("Ekspor mencakup seluruh hasil");
    ui.resultMeta.textContent = details.join(" · ");
    ui.resultMeta.hidden = !details.length;
  }

  function render() {
    renderConnection();
    const running = ["running", "stopping"].includes(state.status);
    const labels = {
      idle: "Siap",
      running: "Memindai",
      stopping: "Menghentikan",
      complete: "Selesai",
      stopped: "Dihentikan",
      partial: "Belum lengkap",
      error: "Perlu diperiksa",
    };
    const groupName = state.groupName || state.availableGroup?.groupName || "";
    ui.groupName.textContent = groupName || "NAMA GRUP";
    ui.groupName.title = groupName;
    ui.statusBadge.textContent = labels[state.status] || "Siap";
    ui.statusBadge.dataset.status = state.status;
    ui.scanMessage.textContent =
      state.message || "Pastikan daftar anggota terlihat di WhatsApp Web.";
    ui.resultCount.textContent =
      state.rows.length.toLocaleString("id-ID") +
      (expectedTotal() ? "/" + expectedTotal() : "");
    const known = state.rows.filter((row) => row.phone).length;
    const admins = state.rows.filter((row) => row.role === "Admin").length;
    ui.phoneCount.textContent = known.toLocaleString("id-ID");
    ui.adminCount.textContent = admins.toLocaleString("id-ID");
    ui.memberCount.textContent = (state.rows.length - admins).toLocaleString(
      "id-ID",
    );
    ui.resultStats.textContent = `${known} nomor · ${admins} admin · ${state.rows.length - admins} member${known < state.rows.length ? ` · ${state.rows.length - known} belum terbaca` : ""}`;
    ui.startButton.disabled =
      initializing || busy || !connected || running || outdated;
    ui.startButton.textContent = busy
      ? "MEMPROSES…"
      : state.status === "idle"
        ? "START"
        : "START ULANG";
    ui.startButton.hidden = running;
    ui.stopButton.hidden = !running;
    ui.stopButton.disabled = busy || !connected || state.status === "stopping";
    ui.countryCode.disabled = busy || running;
    ui.clearButton.disabled =
      initializing ||
      busy ||
      running ||
      !connected ||
      (!state.rows.length && state.status === "idle");
    ui.csvButton.disabled =
      ui.txtButton.disabled =
      ui.copyButton.disabled =
        !state.rows.length;
    ui.copyButton.disabled = !known;
    ui.diagnosticsButton.disabled = initializing || !connected || running;
    const details = [];
    if (Number(state.passes) > 0)
      details.push(
        `${Number(state.passes).toLocaleString("id-ID")} putaran pemindaian`,
      );
    if (running) details.push("Popup boleh ditutup");
    ui.progressMeta.textContent = details.join(" · ");
    ui.progressMeta.hidden = !details.length;
    renderProgress(running);
    renderRows();
  }

  function renderProgress(running) {
    const total = expectedTotal();
    const known = state.rows.filter((row) => row.phone).length;
    ui.scanProgress.classList.toggle("indeterminate", !total && running);
    if (total) {
      const actual = Math.min(100, (state.rows.length / total) * 100);
      const percent = Math.floor(
        state.status === "complete" ? actual : Math.min(99, actual),
      );
      ui.scanProgress.dataset.state = "determinate";
      ui.scanProgress.setAttribute("aria-valuenow", String(percent));
      ui.scanProgress.setAttribute("aria-valuemin", "0");
      ui.scanProgress.setAttribute("aria-valuemax", "100");
      ui.progressFill.style.width = `${percent}%`;
      ui.progressText.textContent = `${state.rows.length.toLocaleString("id-ID")} / ${total.toLocaleString("id-ID")} anggota`;
      ui.scanProgress.setAttribute(
        "aria-valuetext",
        ui.progressText.textContent,
      );
    } else {
      ui.scanProgress.dataset.state = running ? "indeterminate" : "unknown";
      ui.scanProgress.removeAttribute("aria-valuenow");
      ui.scanProgress.removeAttribute("aria-valuemin");
      ui.scanProgress.removeAttribute("aria-valuemax");
      ui.progressFill.style.width = running ? "32%" : "0%";
      ui.progressText.textContent = running
        ? `${known.toLocaleString("id-ID")} nomor terbaca · total belum diketahui`
        : state.rows.length
          ? `${state.rows.length.toLocaleString("id-ID")} anggota · total belum diketahui`
          : "Siap memindai";
      ui.scanProgress.setAttribute(
        "aria-valuetext",
        ui.progressText.textContent,
      );
    }
  }

  async function runCommand(command) {
    if (busy || initializing) return;
    const countryCode = ui.countryCode.value.replace(/^\+/, "");
    if (command === "start" && !/^[1-9]\d{0,3}$/.test(countryCode)) {
      setToolsOpen(true);
      ui.countryCode.focus();
      showNotice(
        "Isi kode negara yang valid, misalnya 62 untuk Indonesia.",
        true,
      );
      return;
    }
    busy = true;
    const currentEpoch = ++epoch;
    showNotice("");
    render();
    try {
      const next = await request(
        command,
        command === "start"
          ? {
              autoScroll: true,
              resolveContacts: true,
              defaultCountryCode: countryCode,
            }
          : undefined,
      );
      if (currentEpoch !== epoch) return;
      if (command === "clear" || command === "start") ui.searchInput.value = "";
      if (command === "clear") resetActivity();
      connectionError = false;
      acceptState(next);
    } catch (error) {
      appendLog(error.message || "Perintah belum dapat dijalankan.", "error");
      showNotice(
        error.message || "Terjadi kesalahan. Silakan coba lagi.",
        true,
      );
    } finally {
      busy = false;
      render();
    }
  }

  async function poll() {
    if (polling || busy || initializing || document.hidden) return;
    polling = true;
    const currentEpoch = epoch;
    try {
      const next = await request("status");
      if (currentEpoch !== epoch || busy) return;
      if (connectionError) showNotice("");
      connectionError = false;
      acceptState(next);
    } catch (error) {
      if (currentEpoch !== epoch || busy) return;
      if (!connectionError)
        appendLog(
          error.message || "Koneksi ke WhatsApp Web terputus.",
          "error",
        );
      connectionError = true;
      showNotice(
        error.message || "Tidak dapat membaca tab WhatsApp Web.",
        true,
      );
      render();
    } finally {
      polling = false;
    }
  }

  function filename(extension) {
    const group =
      String(state.groupName || "anggota-grup")
        .trim()
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
        .replace(/\s+/g, "-")
        .slice(0, 72) || "anggota-grup";
    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    return `${group}-${date}.${extension}`;
  }

  function download(text, extension, mimeType) {
    const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename(extension);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  ui.scanForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void runCommand("start");
  });
  ui.stopButton.addEventListener("click", () => void runCommand("stop"));
  ui.clearButton.addEventListener("click", () => void runCommand("clear"));
  ui.searchInput.addEventListener("input", renderRows);
  ui.toolsToggle.addEventListener("click", () =>
    setToolsOpen(ui.toolsPanel.hidden),
  );
  document.addEventListener("click", (event) => {
    if (
      !ui.toolsPanel.hidden &&
      !ui.toolsPanel.contains(event.target) &&
      !ui.toolsToggle.contains(event.target)
    )
      setToolsOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !ui.toolsPanel.hidden) {
      event.preventDefault();
      setToolsOpen(false, true);
    }
  });
  ui.csvButton.addEventListener("click", () => {
    if (!state.rows.length) return;
    try {
      download(
        globalThis.WAGroupTools.toCSV(state.rows, state.groupName),
        "csv",
        "text/csv;charset=utf-8",
      );
      showNotice(
        `${state.rows.length.toLocaleString("id-ID")} anggota siap diunduh dengan grup, nomor, dan peran.`,
      );
      appendLog("CSV seluruh hasil diunduh.", "success");
    } catch (error) {
      showNotice(error.message || "CSV belum dapat dibuat.", true);
    }
  });
  ui.txtButton.addEventListener("click", () => {
    if (!state.rows.length) return;
    download(
      globalThis.WAGroupTools.toTXT(state.rows, state.groupName),
      "txt",
      "text/plain;charset=utf-8",
    );
    showNotice(
      `${state.rows.length.toLocaleString("id-ID")} anggota siap diunduh sebagai TXT dengan kolom lengkap.`,
    );
    appendLog("TXT seluruh hasil diunduh.", "success");
  });
  ui.copyButton.addEventListener("click", async () => {
    if (!state.rows.some((row) => row.phone)) return;
    try {
      await navigator.clipboard.writeText(
        state.rows
          .filter((row) => row.phone)
          .map((row) => row.phone)
          .join("\n"),
      );
      showNotice(
        `${state.rows.filter((row) => row.phone).length.toLocaleString("id-ID")} nomor disalin.`,
      );
      appendLog("Nomor hasil pemindaian disalin.", "success");
    } catch {
      showNotice(
        "Nomor belum dapat disalin. Gunakan unduhan TXT atau CSV.",
        true,
      );
    }
  });
  ui.diagnosticsButton.addEventListener("click", async () => {
    try {
      const diagnosis = JSON.stringify(await request("diagnostics"), null, 2);
      try {
        await navigator.clipboard.writeText(diagnosis);
        showNotice(
          "Diagnosis struktur disalin. Tidak memuat nama grup, nama anggota, atau nomor asli.",
        );
      } catch {
        download(diagnosis, "json", "application/json;charset=utf-8");
        showNotice(
          "Diagnosis struktur diunduh. Tidak memuat identitas anggota.",
        );
      }
    } catch (error) {
      showNotice(error.message, true);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void poll();
  });
  window.addEventListener("pagehide", () => clearInterval(pollTimer), {
    once: true,
  });

  async function initialize() {
    render();
    try {
      acceptState(await request("status"));
    } catch (error) {
      connectionError = true;
      showNotice(
        error.message || "Tidak dapat menghubungkan WhatsApp Web.",
        true,
      );
    } finally {
      initializing = false;
      render();
      pollTimer = setInterval(() => void poll(), 1000);
    }
  }
  void initialize();
})();

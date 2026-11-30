(() => {
  "use strict";
  if (
    location.origin !== "https://web.whatsapp.com" ||
    globalThis.__WA_GROUP_SCRAPER__
  )
    return;
  const api = globalThis.browser || globalThis.chrome;
  const tools = globalThis.WAGroupTools;
  if (!api?.runtime?.onMessage || !tools?.findParticipantContext) return;
  globalThis.__WA_GROUP_SCRAPER__ = true;
  const empty = () => ({
    extensionVersion: "1.8.0",
    status: "idle",
    message: "Buka daftar anggota grup untuk mulai.",
    groupName: "",
    expectedCount: null,
    rows: [],
    startedAt: null,
    finishedAt: null,
    passes: 0,
    recoveries: 0,
    renderWaits: 0,
    reason: "",
    expansion: "not_started",
    options: {},
  });
  let state = empty(),
    generation = 0,
    activeContext = null,
    activeRun = null;
  const scrollPositions = new Map();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const snapshot = () => {
    let availableGroup = null;
    if (state.status === "idle") {
      try {
        const context = tools.findParticipantContext(document, {
          allowPreview: true,
        });
        availableGroup = {
          groupName: context.groupName || "Grup WhatsApp",
          expectedCount: context.expectedCount || null,
        };
      } catch {
        /* The member panel may not be open yet. */
      }
    }
    return {
      ...state,
      availableGroup,
      options: { ...state.options },
      rows: state.rows.map((row) => ({ ...row })),
    };
  };
  function restoreScroll() {
    for (const [element, saved] of scrollPositions) {
      if (element.isConnected && tools.isContextValid(saved.context)) {
        element.scrollTop = saved.top;
        element.dispatchEvent(new Event("scroll", { bubbles: true }));
      }
    }
    scrollPositions.clear();
    activeContext = null;
  }
  function stopped() {
    Object.assign(state, {
      status: "stopped",
      finishedAt: Date.now(),
      reason: "user",
      message: "Dihentikan. Hasil sementara tetap bisa diekspor.",
    });
  }
  function stop(clear = false) {
    generation++;
    if (activeRun) activeRun.controller.abort();
    if (activeRun?.lookup) {
      activeRun.pendingClear ||= clear;
      activeRun.stopping = true;
      state.status = "stopping";
      state.message = "Menghentikan dan mengembalikan daftar anggota…";
      return;
    }
    activeRun = null;
    restoreScroll();
    if (clear) state = empty();
    else if (state.status === "running") stopped();
  }
  async function scan(context, run, options) {
    const unique = new Map(),
      attempted = new Set(),
      previewUnknownKeys = new Set();
    let bottomRounds = 0,
      stuckRounds = 0,
      staleDistance = 0,
      lastEntries = [],
      signature = "",
      lastProgressAt = Date.now(),
      pendingStep = null;
    const avoidedScrollers = new Set(),
      verificationSweeps = new Set();
    const autoScroll = options.autoScroll !== false;
    let scroll = context.scrollElement;
    const current = () => run.token === generation;
    const valid = () => current() && tools.isContextValid(context);
    const rows = () => {
      if (current()) state.rows = [...unique.values()];
    };
    const adoptContext = (restored) => {
      if (activeRun !== run) return;
      const changedScroll = scroll !== restored.scrollElement;
      context = restored;
      state.expectedCount =
        restored.expectedCount || state.expectedCount || null;
      scroll = restored.scrollElement;
      activeContext = restored;
      if (scroll && !scrollPositions.has(scroll))
        scrollPositions.set(scroll, {
          context: restored,
          top: scroll.scrollTop,
        });
      else if (scroll) scrollPositions.get(scroll).context = restored;
      if (changedScroll) {
        bottomRounds = stuckRounds = staleDistance = 0;
        pendingStep = null;
        lastProgressAt = Date.now();
      }
    };
    const refresh = (avoidScrollElements) => {
      if (!current() || !tools.refreshParticipantContext) return false;
      const refreshed = tools.refreshParticipantContext(context, {
        avoidScrollElements,
      });
      if (!refreshed) return false;
      adoptContext(refreshed);
      state.recoveries++;
      return valid();
    };
    const ensureContext = () => {
      if (
        valid() &&
        scroll?.isConnected !== false &&
        (!autoScroll || scroll?.clientHeight > 0)
      )
        return true;
      return refresh();
    };
    async function settle(action, expectMutation, quietMs = 120) {
      if (!tools.waitForParticipantRender) {
        action?.();
        await wait(expectMutation ? 650 : 750);
        return { loading: tools.isParticipantLoading?.(context) === true };
      }
      try {
        const result = await tools.waitForParticipantRender(context, {
          action,
          expectMutation,
          quietMs,
          signal: run.controller.signal,
          isCurrent: current,
        });
        if (current()) state.renderWaits++;
        return result;
      } catch (error) {
        if (error.name === "AbortError" || !refresh()) throw error;
        return {
          changed: true,
          loading: tools.isParticipantLoading?.(context) === true,
        };
      }
    }
    async function moveTo(top, quietMs = 120) {
      const element = scroll;
      const previous = element.scrollTop;
      const expectMutation = Math.abs(top - previous) > 0.5;
      return settle(
        () => {
          element.scrollTop = top;
          element.dispatchEvent(new Event("scroll", { bubbles: true }));
        },
        expectMutation,
        quietMs,
      );
    }
    function remember(
      entry,
      key,
      phone = entry.phone,
      source = entry.numberStatus,
    ) {
      if (!current()) return;
      const record = {
        phone: phone || "",
        name: entry.name || "",
        role: entry.role === "Admin" ? "Admin" : "Member",
        numberStatus: source || (phone ? "Dari daftar" : "Belum terbaca"),
      };
      const storeKey = phone ? `phone:${phone}` : key;
      const existing = unique.get(storeKey);
      if (existing) {
        record.name = existing.name || record.name;
        if (existing.role === "Admin") record.role = "Admin";
        if (existing.numberStatus === "Info kontak")
          record.numberStatus = existing.numberStatus;
      }
      unique.set(storeKey, record);
      rows();
    }
    async function capture({ preview = false, resolveContacts = true } = {}) {
      const entries = tools.collectParticipantEntries
        ? tools.collectParticipantEntries(context, options.defaultCountryCode)
        : tools.collectParticipants(context, options.defaultCountryCode);
      lastEntries = entries;
      const nextSignature = JSON.stringify(
        entries.map((entry) => entry.key || entry.phone || entry.name),
      );
      if (nextSignature !== signature) {
        lastProgressAt = Date.now();
        staleDistance = 0;
      }
      signature = nextSignature;
      if (!preview && entries.length) {
        // Unknown preview rows have different positions in the full list. They
        // cannot be merged by name; replace them once the full list is readable.
        for (const key of previewUnknownKeys) unique.delete(key);
        previewUnknownKeys.clear();
      }
      for (let index = 0; index < entries.length; index++) {
        if (!valid()) return;
        const entry = entries[index],
          key = entry.key || `row:${index}:${entry.name || entry.phone}`;
        // An attempted lookup has already been retained under its row key or phone.
        if (!entry.phone && attempted.has(key)) continue;
        remember(entry, key);
        if (preview && !entry.phone) previewUnknownKeys.add(key);
        if (
          entry.phone ||
          !resolveContacts ||
          options.resolveContacts === false ||
          !tools.resolveParticipantPhone ||
          !tools.collectParticipantEntries
        )
          continue;
        attempted.add(key);
        const liveEntry = tools
          .collectParticipantEntries(context, options.defaultCountryCode)
          .find((item) => item.key === key);
        if (!liveEntry) continue;
        state.message = `Membaca Info kontak: ${entry.name}. ${state.rows.filter((row) => row.phone).length} nomor terbaca…`;
        run.lookup = true;
        try {
          const result = await tools.resolveParticipantPhone(
            context,
            liveEntry,
            {
              defaultCountryCode: options.defaultCountryCode,
              signal: run.controller.signal,
              isCurrent: current,
              onContextRestored: adoptContext,
            },
          );
          if (!current()) return;
          if (result.context) adoptContext(result.context);
          if (!valid())
            throw new Error(
              "Grup atau daftar anggota berubah sebelum nomor kontak disimpan.",
            );
          if (result.phone) {
            unique.delete(key);
            remember(entry, key, result.phone, "Info kontak");
          }
        } finally {
          run.lookup = false;
        }
      }
      if (!current()) return;
      state.passes++;
      const known = state.rows.filter((row) => row.phone).length;
      state.message = `${state.rows.length} anggota, ${known} nomor terbaca. ${autoScroll ? "Menelusuri daftar anggota…" : "Membaca anggota yang tampil…"}`;
    }
    try {
      if (context.isPreview) {
        await capture({ preview: true, resolveContacts: false });
        if (!current()) return;
      }
      state.expansion = context.isPreview
        ? autoScroll
          ? "opening"
          : "visible_only"
        : "not_needed";
      if (context.isPreview && autoScroll) {
        state.message = `${state.rows.length} anggota sudah terbaca. Membuka daftar semua anggota…`;
        const expanded = await tools.openFullParticipantList(context, {
          signal: run.controller.signal,
          isCurrent: current,
        });
        if (!current()) return;
        adoptContext(expanded);
        state.expansion = "opened";
      }
      if (!valid())
        throw new Error(
          "Daftar anggota berubah. Buka kembali daftar anggota lalu pindai ulang.",
        );
      await capture({
        preview: context.isPreview,
        resolveContacts: !context.isPreview,
      });
      if (!current()) return;
      if (autoScroll && scroll) {
        await moveTo(0);
      }
      while (current()) {
        if (!ensureContext())
          throw new Error(
            "Panel anggota ditutup atau grup berubah. Hasil sementara tetap tersedia.",
          );
        if (context.isPreview && autoScroll) {
          const expanded = await tools.openFullParticipantList(context, {
            signal: run.controller.signal,
            isCurrent: current,
          });
          if (!current()) return;
          adoptContext(expanded);
          state.expansion = "opened";
          await moveTo(0);
        }
        if (tools.isParticipantLoading?.(context) === true) {
          state.message = "Menunggu WhatsApp memuat daftar anggota…";
          await settle(undefined, false, 350);
          continue;
        }
        const before = unique.size;
        await capture({
          preview: context.isPreview,
          resolveContacts: !context.isPreview,
        });
        if (!current()) return;
        if (!ensureContext())
          throw new Error(
            "Daftar anggota berubah setelah membaca kontak. Buka daftar anggota kembali.",
          );
        if (!autoScroll || !scroll) {
          state.reason = "visible_only";
          break;
        }
        const atBottom =
          scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
        const loading = tools.isParticipantLoading?.(context) === true;
        if (unique.size !== before) lastProgressAt = Date.now();
        if (pendingStep && pendingStep.element === scroll) {
          const distance = Math.abs(scroll.scrollTop - pendingStep.top);
          staleDistance =
            !loading &&
            signature === pendingStep.signature &&
            unique.size === before
              ? staleDistance + distance
              : 0;
        }
        bottomRounds =
          atBottom && !loading && unique.size === before ? bottomRounds + 1 : 0;
        const bottomSettled =
          !tools.waitForParticipantRender ||
          Date.now() - lastProgressAt >= 1500;
        if (bottomRounds >= 5 && bottomSettled) {
          if (state.expectedCount && unique.size < state.expectedCount) {
            if (
              scroll.scrollHeight > scroll.clientHeight + 1 &&
              !verificationSweeps.has(scroll)
            ) {
              verificationSweeps.add(scroll);
              state.recoveries++;
              bottomRounds = 0;
              pendingStep = null;
              lastProgressAt = Date.now();
              state.message =
                "Memeriksa ulang daftar dengan langkah lebih rapat…";
              await moveTo(0);
              continue;
            }
            avoidedScrollers.add(scroll);
            const previous = scroll;
            if (refresh(avoidedScrollers) && scroll !== previous) {
              state.message = "Memeriksa area gulir anggota lainnya…";
              await moveTo(0);
              continue;
            }
          }
          state.reason = "end_of_list";
          break;
        }
        const previous = scroll.scrollTop;
        const element = scroll;
        const heights = lastEntries.map(
          (entry) => entry.element?.getBoundingClientRect().height || 0,
        );
        const staleLimit = Math.max(
          scroll.clientHeight * 2,
          ...heights.map((height) => height * 2),
          1,
        );
        if (!atBottom && staleDistance >= staleLimit) {
          avoidedScrollers.add(scroll);
          if (refresh(avoidedScrollers) && scroll !== element) {
            state.message =
              "Mengganti area gulir karena baris anggota belum bergerak…";
            await moveTo(0);
            continue;
          }
          staleDistance = 0;
        }
        let step =
          tools.participantScrollStep?.(context, lastEntries) ||
          Math.max(1, scroll.clientHeight * 0.65);
        if (verificationSweeps.has(scroll)) step *= 0.5;
        const target = Math.min(
          scroll.scrollTop + step,
          Math.max(0, scroll.scrollHeight - scroll.clientHeight),
        );
        pendingStep = { element: scroll, top: scroll.scrollTop, signature };
        await moveTo(target, atBottom ? 350 : 120);
        if (!current()) return;
        stuckRounds =
          scroll === element &&
          !atBottom &&
          Math.abs(scroll.scrollTop - previous) < 0.5
            ? stuckRounds + 1
            : 0;
        if (stuckRounds >= 6) {
          avoidedScrollers.add(scroll);
          if (refresh(avoidedScrollers) && scroll !== element) {
            await moveTo(0);
            continue;
          }
          state.status = "stopped";
          state.reason = "scroll_stuck";
          state.message =
            "Daftar tidak bisa digulir. Buka daftar anggota lengkap lalu pindai ulang.";
          break;
        }
      }
      if (!current()) return;
      if (state.status === "running") {
        state.status = "complete";
        const known = state.rows.filter((row) => row.phone).length,
          missing = state.rows.length - known;
        state.message = `${state.rows.length}${state.expectedCount ? "/" + state.expectedCount : ""} anggota, ${known} nomor terbaca${missing ? `, ${missing} belum terbaca` : ""}. ${state.reason === "visible_only" ? "Hanya anggota yang tampil dipindai." : "Daftar mencapai akhir."}`;
        if (
          !state.rows.length ||
          (state.expectedCount && state.rows.length < state.expectedCount) ||
          (state.rows.length && !known)
        ) {
          state.status = "partial";
          state.reason = !state.rows.length
            ? "no_members"
            : !known
              ? "no_numbers"
              : "count_mismatch";
          state.message = !state.rows.length
            ? "Belum ada baris anggota yang dapat dibaca. Tunggu daftar tampil atau buka daftar lengkap, lalu pindai ulang."
            : !known
              ? `${state.rows.length}${state.expectedCount ? "/" + state.expectedCount : ""} anggota terbaca, tetapi belum ada nomor. Pembacaan nomor belum berhasil; ini bukan bukti nomor disembunyikan. Gunakan Salin diagnosis.`
              : `${state.rows.length}/${state.expectedCount} anggota terbaca. Pemindaian belum menjangkau seluruh daftar. Buka daftar lengkap atau gunakan Salin diagnosis.`;
        }
      }
      state.finishedAt = Date.now();
    } catch (error) {
      const openingFailed = state.expansion === "opening";
      if (current() && openingFailed) state.expansion = "failed";
      if (current())
        Object.assign(state, {
          status: openingFailed && state.rows.length ? "partial" : "error",
          message:
            openingFailed && state.rows.length
              ? `${state.rows.length}${state.expectedCount ? "/" + state.expectedCount : ""} anggota, ${state.rows.filter((row) => row.phone).length} nomor sudah terbaca dan bisa diekspor. Panel daftar lengkap belum dikenali; hasil ini masih sebagian.`
              : error.message ||
                "Pemindaian gagal. Buka kembali daftar anggota.",
          reason: openingFailed ? "open_list_failed" : "context_changed",
          finishedAt: Date.now(),
        });
    } finally {
      if (activeRun === run) {
        restoreScroll();
        activeRun = null;
        if (run.stopping) {
          if (run.pendingClear) state = empty();
          else stopped();
        }
      }
    }
  }
  function start(options = {}) {
    if (state.status === "running" || state.status === "stopping") return;
    tools.beginParticipantScan?.(document);
    const context = tools.findParticipantContext(document, {
      allowPreview: true,
    });
    const run = {
      token: ++generation,
      controller: new AbortController(),
      lookup: false,
      stopping: false,
      pendingClear: false,
    };
    activeRun = run;
    activeContext = context;
    scrollPositions.clear();
    if (context.scrollElement)
      scrollPositions.set(context.scrollElement, {
        context,
        top: context.scrollElement.scrollTop,
      });
    const settings = {
      autoScroll: options.autoScroll !== false,
      resolveContacts: options.resolveContacts !== false,
      defaultCountryCode: options.defaultCountryCode || "62",
    };
    state = {
      ...empty(),
      status: "running",
      groupName: context.groupName || "Grup WhatsApp",
      expectedCount: context.expectedCount || null,
      startedAt: Date.now(),
      message: "Membaca daftar anggota…",
      options: settings,
    };
    void scan(context, run, settings);
  }
  api.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request?.type !== "WA_GROUP_SCRAPER" || sender.id !== api.runtime.id)
      return false;
    try {
      switch (request.command) {
        case "diagnostics":
          sendResponse({
            ok: true,
            state: snapshot(),
            diagnostics: {
              ...tools.describeParticipantContext(
                tools.findParticipantContext(document, { allowPreview: true }),
              ),
              scan: {
                status: state.status,
                reason: state.reason,
                expansion: state.expansion,
                passes: state.passes,
                recoveries: state.recoveries,
                renderWaits: state.renderWaits,
                collectedMembers: state.rows.length,
                collectedPhones: state.rows.filter((row) => row.phone).length,
              },
            },
          });
          return false;
        case "start":
          start(request.options);
          break;
        case "stop":
          stop();
          break;
        case "clear":
          stop(true);
          break;
        case "status":
          break;
        default:
          throw new Error("Perintah tidak dikenal.");
      }
      sendResponse({ ok: true, state: snapshot() });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error.message || "Tidak dapat membaca daftar anggota.",
      });
    }
    return false;
  });
})();

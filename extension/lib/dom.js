/* Observe only the verified participant panel during an active scan. */
(() => {
  "use strict";
  const api = (globalThis.WAGroupTools ||= {});
  if (api.waitForParticipantRender) return;

  const ROW =
    '[role="listitem"], [role="row"], [data-testid="group-participant"], [data-testid="participant-row"], [data-testid="cell-frame-container"]';
  const ATTRIBUTES = [
    "aria-busy",
    "aria-hidden",
    "hidden",
    "style",
    "class",
    "title",
    "dir",
    "role",
    "data-testid",
    "data-icon",
  ];

  function participantScrollStep(context, entries) {
    const scroll = context?.scrollElement;
    if (!scroll) return 1;
    const bounds = scroll.getBoundingClientRect();
    const viewport = Math.max(1, scroll.clientHeight || bounds.height || 1);
    const top = bounds.top || 0;
    const bottom = top + viewport;
    const elements = entries
      ? entries.map((entry) => entry.element).filter(Boolean)
      : [...context.root.querySelectorAll(ROW)].filter((element) => {
          const parent = element.parentElement?.closest(ROW);
          return !parent || !context.root.contains(parent);
        });
    const rows = [...new Set(elements)]
      .map((element) => element.getBoundingClientRect())
      .filter(
        (rect) => rect.height > 0 && rect.bottom > top && rect.top < bottom,
      );
    if (!rows.length) return Math.max(1, viewport * 0.65);
    const heights = rows.map((rect) => rect.height).sort((a, b) => a - b);
    const middle = Math.floor(heights.length / 2);
    const median =
      heights.length % 2
        ? heights[middle]
        : (heights[middle - 1] + heights[middle]) / 2;
    // A virtualizer can mount fewer rows than fit in the current viewport.
    // Keep overlap with the rendered rows as well as the physical viewport.
    const coverage = Math.min(
      viewport,
      Math.max(...rows.map((rect) => Math.min(bottom, rect.bottom))) -
        Math.min(...rows.map((rect) => Math.max(top, rect.top))),
    );
    const readable = Math.max(1, coverage);
    return Math.max(
      1,
      Math.min(readable * 0.65, readable - Math.min(median, readable * 0.5)),
    );
  }

  function waitForParticipantRender(context, options = {}) {
    const {
      signal,
      isCurrent,
      action,
      expectMutation = typeof action === "function",
      timeoutMs = 2000,
      quietMs = 120,
    } = options;
    const root = context?.root;
    const scroll = context?.scrollElement;
    const view = root?.ownerDocument?.defaultView || globalThis;
    const duration = Math.max(1, Number(timeoutMs) || 2000);
    const quiet = Math.max(1, Math.min(duration, Number(quietMs) || 120));
    const started = view.performance.now();
    return new Promise((resolve, reject) => {
      let observer,
        resizeObserver,
        quietTimer,
        deadlineTimer,
        finished = false,
        actionPending = false,
        changed = false,
        resized = false,
        mutations = 0;
      const abortError = () =>
        new view.DOMException("Pemindaian dibatalkan.", "AbortError");
      function checkCurrent() {
        if (signal?.aborted || isCurrent?.() === false) throw abortError();
        if (
          !root?.isConnected ||
          !scroll?.isConnected ||
          root.matches("html, body") ||
          scroll.matches("html, body") ||
          api.isContextValid?.(context) === false
        ) {
          const error = new Error(
            "Panel anggota berubah saat menunggu tampilan. Hasil sementara tetap tersedia.",
          );
          error.name = "ParticipantContextError";
          throw error;
        }
      }
      function cleanup() {
        view.clearTimeout(quietTimer);
        view.clearTimeout(deadlineTimer);
        observer?.disconnect();
        resizeObserver?.disconnect();
        scroll?.removeEventListener("scroll", onScroll, true);
        view.removeEventListener("resize", onResize);
        signal?.removeEventListener("abort", onAbort);
      }
      function fail(error) {
        if (finished) return;
        finished = true;
        cleanup();
        reject(error);
      }
      function complete(timedOut) {
        if (finished) return;
        try {
          checkCurrent();
          const loading = api.isParticipantLoading?.(context) === true;
          if (
            !timedOut &&
            (actionPending || loading || (expectMutation && !changed))
          ) {
            scheduleQuiet();
            return;
          }
          finished = true;
          cleanup();
          resolve({
            changed,
            mutations,
            resized,
            loading,
            timedOut,
            elapsedMs: Math.max(0, view.performance.now() - started),
          });
        } catch (error) {
          fail(error);
        }
      }
      function scheduleQuiet() {
        if (finished) return;
        view.clearTimeout(quietTimer);
        quietTimer = view.setTimeout(() => complete(false), quiet);
      }
      function onScroll() {
        scheduleQuiet();
      }
      function onResize() {
        resized = true;
        scheduleQuiet();
      }
      function onAbort() {
        fail(abortError());
      }
      try {
        checkCurrent();
        if (typeof view.MutationObserver === "function") {
          observer = new view.MutationObserver((records) => {
            try {
              checkCurrent();
              const relevant = records.filter(
                (record) =>
                  root === record.target ||
                  root.contains(record.target) ||
                  (scroll === record.target && record.type === "attributes"),
              );
              if (relevant.length) {
                mutations += relevant.length;
                changed = true;
                scheduleQuiet();
              }
            } catch (error) {
              fail(error);
            }
          });
          observer.observe(root, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: ATTRIBUTES,
          });
          // Observe a bounded parent only for replacement of the verified root.
          const parent = root.parentElement;
          if (parent && parent !== scroll && !parent.matches("html, body"))
            observer.observe(parent, { childList: true });
          if (scroll !== root)
            observer.observe(scroll, {
              childList: scroll === parent,
              attributes: true,
              attributeFilter: ATTRIBUTES,
            });
        }
        if (typeof view.ResizeObserver === "function") {
          resizeObserver = new view.ResizeObserver(onResize);
          resizeObserver.observe(root);
          if (scroll !== root) resizeObserver.observe(scroll);
        }
        scroll.addEventListener("scroll", onScroll, {
          capture: true,
          passive: true,
        });
        view.addEventListener("resize", onResize, { passive: true });
        signal?.addEventListener("abort", onAbort, { once: true });
        deadlineTimer = view.setTimeout(() => complete(true), duration);
        if (typeof action === "function") {
          actionPending = true;
          const result = action();
          if (result && typeof result.then === "function") {
            Promise.resolve(result).then(() => {
              actionPending = false;
              scheduleQuiet();
            }, fail);
          } else actionPending = false;
        }
        scheduleQuiet();
      } catch (error) {
        fail(error);
      }
    });
  }

  Object.assign(api, { participantScrollStep, waitForParticipantRender });
})();

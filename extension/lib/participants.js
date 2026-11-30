/* Deliberately limited to the visible participant list, never message text. */
(() => {
  "use strict";
  const api = (globalThis.WAGroupTools ||= {});
  if (api.findParticipantContext) return;
  const states = new WeakMap();
  const verifiedLists = new WeakMap();
  const transitions = new WeakMap();
  const MEMBER =
    /^(?:(?:group\s+)?(?:members?|participants?)|anggota(?:\s+grup)?|peserta(?:\s+grup)?)(?:\s*[:(]?\s*[\d.,]+\s*\)?)?$|^[\d.,]+\s+(?:members?|participants?|anggota(?:\s+grup)?|peserta(?:\s+grup)?)$/iu;
  const INFO = /^(?:group info(?:rmation)?|info(?:rmasi)? grup)$/iu;
  const END =
    /^(?:exit group|report group|delete group|keluar(?: dari)? grup|laporkan grup|hapus grup)$/iu;
  const VIEW_ALL =
    /^(?:(?:view|see|show)\s*all|lihat\s*semua|tampilkan\s*semua)(?:[\s\d.,()]|members?|participants?|anggota|peserta|more|others?|lainnya)*$|^(?:(?:view|see|show|lihat|tampilkan)\s+[\d.,]+(?:\s+(?:members?|participants?|anggota|peserta))?\s+(?:more|others?|lainnya))$/iu;
  const CHAT =
    '[data-pre-plain-text], [data-testid="msg-container"], [data-testid="conversation-panel-messages"], [role="log"]';
  const ROWS =
    '[role="listitem"], [role="row"], [role="button"], button, [data-testid="group-participant"], [data-testid="participant-row"]';
  const ROW_BOUNDARY =
    '[role="listitem"], [role="row"], [data-testid="cell-frame-container"], [data-testid="group-participant"], [data-testid="participant-row"]';
  const PRIMARY =
    '[data-testid="cell-frame-primary"], [data-testid="cell-frame-title"], [data-testid="participant-name"], [data-testid="participant-phone"], [data-testid="contact-info-name"]';
  const FIELD = 'span[title], [dir="auto"], [dir="ltr"], a[href^="tel:"]';
  const ADMIN = /^(?:group admin|admin grup|admin|group owner|pemilik grup)$/iu;
  const EXPLICIT_SECONDARY =
    '[data-testid*="about"], [data-testid*="status"], [aria-label="About" i], [aria-label="Status" i], [aria-label="Tentang" i], [aria-label="Info kontak" i]';
  const SECONDARY =
    '[data-testid="cell-frame-secondary"], [data-testid*="about"], [data-testid*="status"], [aria-hidden="true"], [hidden]';
  const clean = (value) => api.cleanText(value).replace(/\s+/g, " ");
  const follows = (element, reference) =>
    element !== reference &&
    Boolean(reference.compareDocumentPosition(element) & 4);

  function visible(element) {
    if (!element?.isConnected || element.nodeType !== 1) return false;
    for (let current = element; current; current = current.parentElement) {
      if (
        current.hidden ||
        current.hasAttribute("inert") ||
        current.getAttribute("aria-hidden") === "true"
      )
        return false;
      const style = element.ownerDocument.defaultView.getComputedStyle(current);
      if (
        style.display === "none" ||
        ["hidden", "collapse"].includes(style.visibility)
      )
        return false;
    }
    return true;
  }
  function displayed(element) {
    if (!element?.isConnected) return false;
    for (let node = element; node; node = node.parentElement) {
      if (node.hidden) return false;
      const style = node.ownerDocument.defaultView.getComputedStyle(node);
      if (
        style.display === "none" ||
        ["hidden", "collapse"].includes(style.visibility)
      )
        return false;
    }
    return true;
  }
  const forbidden = (element) =>
    !element ||
    element.matches("html, body, #main, #pane-side") ||
    Boolean(
      element.closest("#pane-side") ||
      element.closest(CHAT) ||
      element.querySelector(CHAT),
    );

  function matching(root, pattern) {
    const elements = [
      ...root.querySelectorAll(
        '[role="heading"], h1, h2, h3, h4, header, span, div, p, button',
      ),
    ];
    if (root.nodeType === 1) elements.unshift(root);
    return elements.filter((element) => {
      if (
        element.closest("#pane-side") ||
        element.closest(CHAT) ||
        element.matches("#main") ||
        element.querySelector(CHAT) ||
        !visible(element)
      )
        return false;
      const text = clean(element.textContent);
      return (
        text.length <= 100 &&
        pattern.test(text) &&
        ![...element.children].some((child) =>
          pattern.test(clean(child.textContent)),
        )
      );
    });
  }

  function dialogLabel(dialog) {
    const direct = clean(dialog.getAttribute("aria-label"));
    if (MEMBER.test(direct)) return direct;
    const labelled = clean(
      (dialog.getAttribute("aria-labelledby") || "")
        .split(/\s+/)
        .map((id) => dialog.ownerDocument.getElementById(id)?.textContent || "")
        .join(" "),
    );
    if (MEMBER.test(labelled)) return labelled;
    const heading = matching(dialog, MEMBER).find(
      (element) => !element.closest(ROWS),
    );
    return heading ? clean(heading.textContent) : "";
  }

  function secondary(element, row) {
    const excluded = element.closest(SECONDARY);
    if (excluded && row.contains(excluded)) return true;
    for (
      let current = element;
      current && current !== row;
      current = current.parentElement
    ) {
      if (
        /^(?:about|status|tentang|info kontak)$/iu.test(
          clean(current.getAttribute("aria-label")),
        )
      )
        return true;
    }
    return false;
  }

  function identity(row) {
    for (const area of row.querySelectorAll(PRIMARY)) {
      if (visible(area) && !secondary(area, row))
        return (
          [...area.querySelectorAll("[title]")].find(
            (node) => visible(node) && !secondary(node, row),
          ) || area
        );
    }
    // Use the first identity in document order, never a later About/status title.
    return (
      [
        ...(row.matches(FIELD) ? [row] : []),
        ...row.querySelectorAll(FIELD + ', [role="heading"]'),
      ].find((node) => visible(node) && !secondary(node, row)) || null
    );
  }

  function belongsToRow(element, row) {
    const owner = element.closest(
      '[role="listitem"], [role="row"], [data-testid="group-participant"], [data-testid="participant-row"]',
    );
    return (
      row.contains(element) && (!owner || owner === row || !row.contains(owner))
    );
  }

  function secondaryPhoneFields(row, countryCode) {
    const candidates = [];
    const textParts = (element) => {
      const parts = [];
      const walker = element.ownerDocument.createTreeWalker(element, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        const excluded = parent.closest(EXPLICIT_SECONDARY);
        if (visible(parent) && !(excluded && row.contains(excluded))) {
          const value = clean(node.nodeValue);
          if (value) parts.push(value);
        }
      }
      return parts;
    };
    for (const frame of row.querySelectorAll(
      '[data-testid="cell-frame-container"]',
    )) {
      if (
        !belongsToRow(frame, row) ||
        !frame.querySelector('[data-testid="cell-frame-title"]')
      )
        continue;
      for (const detail of frame.querySelectorAll(
        '[data-testid="cell-frame-secondary"]',
      )) {
        if (detail.closest('[data-testid="cell-frame-container"]') !== frame)
          continue;
        for (const cell of detail.querySelectorAll('[role="gridcell"]')) {
          if (!belongsToRow(cell, row) || !visible(cell)) continue;
          const parts = textParts(cell);
          if (
            !api.normalizePhone(parts.join(" "), countryCode) &&
            parts.some(
              (part) =>
                !api.normalizePhone(part, countryCode) &&
                !/^[,;|·—–-]+$/u.test(part),
            )
          )
            continue;
          for (const field of [
            cell,
            ...cell.querySelectorAll('span, a[href^="tel:"]'),
          ]) {
            // This participant layout renders its identity number as a plain
            // span in the secondary gridcell, without title or dir.
            // Read the complete displayed value, never an About title or substring.
            if (!visible(field) || !belongsToRow(field, row)) continue;
            const excluded = field.closest(EXPLICIT_SECONDARY);
            if (excluded && row.contains(excluded)) continue;
            const phone = api.normalizePhone(
              textParts(field).join(" "),
              countryCode,
            );
            if (phone) candidates.push({ field, phone });
          }
        }
      }
    }
    return candidates;
  }

  function hasAdminMarker(row) {
    return [...row.querySelectorAll('[data-testid="group-admin-marker"]')].some(
      (marker) => {
        if (!belongsToRow(marker, row)) return false;
        const excluded = marker.closest(EXPLICIT_SECONDARY);
        if (excluded && row.contains(excluded)) return false;
        // aria-hidden removes a decorative badge from the accessibility tree;
        // it does not hide the visible badge. CSS/hidden/inert still apply.
        for (let node = marker; node; node = node.parentElement) {
          if (node.hidden || node.hasAttribute("inert")) return false;
          const style = node.ownerDocument.defaultView.getComputedStyle(node);
          if (
            style.display === "none" ||
            ["hidden", "collapse"].includes(style.visibility)
          )
            return false;
        }
        return marker.isConnected;
      },
    );
  }

  function participantRows(root) {
    const hasIdentity = (node) =>
      visible(node) &&
      !node.closest(CHAT) &&
      !node.closest(SECONDARY) &&
      identity(node);
    const rowLike = (node) =>
      hasIdentity(node) &&
      (node.matches(ROW_BOUNDARY) ||
        node.querySelector(PRIMARY + ', img, [data-testid="avatar"]') ||
        [...node.querySelectorAll(FIELD)].some(
          (field) =>
            !secondary(field, node) &&
            [field.getAttribute("title"), field.textContent].some((value) =>
              api.normalizePhone(value),
            ),
        ));
    const found = new Set();
    for (const seed of root.querySelectorAll(
      ROWS + ", " + PRIMARY + ", " + FIELD,
    )) {
      if (!hasIdentity(seed)) continue;
      const boundary = seed.closest(ROW_BOUNDARY);
      if (boundary && boundary !== root && root.contains(boundary)) {
        found.add(boundary);
        continue;
      }
      let selected = seed.matches(ROWS) ? seed : null;
      for (
        let node = seed;
        node && node !== root && root.contains(node);
        node = node.parentElement
      ) {
        if (node.querySelectorAll(ROW_BOUNDARY).length > 1) break;
        const parent = node.parentElement;
        if (!parent) break;
        const siblings = [...parent.children].filter(
          (sibling) => sibling.tagName === node.tagName && rowLike(sibling),
        );
        if (
          rowLike(node) &&
          (siblings.length >= 2 ||
            parent.matches(
              '[role="list"], [data-testid="participants-list"], [data-testid="group-participants"]',
            ))
        ) {
          selected = node;
          break;
        }
      }
      if (selected && selected !== root) found.add(selected);
    }
    const rows = [...found];
    return rows
      .filter(
        (row) => !rows.some((outer) => outer !== row && outer.contains(row)),
      )
      .sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
  }

  function readIdentity(row, countryCode) {
    const areas = [...row.querySelectorAll(PRIMARY)].filter(
      (area) => visible(area) && !secondary(area, row),
    );
    const first = identity(row);
    const all = [...row.querySelectorAll(FIELD)].filter(
      (node) => visible(node) && !secondary(node, row),
    );
    const fields = areas.length
      ? [
          ...new Set(
            areas.flatMap((area) => [area, ...area.querySelectorAll(FIELD)]),
          ),
        ]
      : [first];
    // A pushname is a separate label, not the primary phone field. Its order can vary.
    if (
      !areas.length &&
      /^~\s*\S/.test(clean(first?.getAttribute("title") || first?.textContent))
    )
      fields.push(...all);
    const phones = new Map();
    for (const field of fields.filter(Boolean)) {
      if (!visible(field) || secondary(field, row)) continue;
      for (const value of [
        field.getAttribute("title"),
        field.getAttribute("aria-label"),
        field.matches('a[href^="tel:"]')
          ? field.getAttribute("href").slice(4)
          : field.textContent,
      ]) {
        const phone = api.normalizePhone(value, countryCode);
        if (phone) phones.set(phone, field);
      }
    }
    if (!phones.size) {
      for (const { field, phone } of secondaryPhoneFields(row, countryCode))
        phones.set(phone, field);
    }
    const phone = phones.size === 1 ? [...phones.keys()][0] : "";
    const nameCandidates = [
      ...fields.filter(Boolean),
      ...row.querySelectorAll(
        '[data-testid="pushname"], [data-testid="participant-display-name"]',
      ),
    ];
    let name = "",
      nameNode = null;
    for (const field of nameCandidates) {
      if (!visible(field) || secondary(field, row)) continue;
      for (const value of [field.getAttribute("title"), field.textContent]) {
        const text = clean(value);
        if (
          !text ||
          api.normalizePhone(text, countryCode) ||
          (field.children.length && !field.hasAttribute("title"))
        )
          continue;
        if (ADMIN.test(text) && field !== first && !text.startsWith("~"))
          continue;
        name = text.replace(/^~\s*/, "");
        nameNode = field;
        break;
      }
      if (name) break;
    }
    if (!name) {
      const pushname = all.find((node) =>
        /^~\s*\S/.test(clean(node.getAttribute("title") || node.textContent)),
      );
      if (pushname) {
        name = clean(
          pushname.getAttribute("title") || pushname.textContent,
        ).replace(/^~\s*/, "");
        nameNode = pushname;
      }
    }
    return {
      phone,
      name,
      primary: phone ? phones.get(phone) : nameNode || first,
      nameNode,
    };
  }

  function section(panel, marker) {
    for (
      let node = marker.parentElement;
      node && panel.contains(node);
      node = node.parentElement
    ) {
      if (forbidden(node)) return null;
      if (
        participantRows(node).some(
          (row) => !row.contains(marker) && follows(row, marker),
        )
      )
        return node;
      if (node === panel) break;
    }
    return null;
  }

  function scrollCandidates(root, panel) {
    const rows = participantRows(root);
    const ancestors = new Map();
    // A pinned participant can sit outside the virtual list. Inspect ancestors
    // of every native row instead of assuming that the first row owns scrolling.
    for (const row of rows.length ? rows : [root]) {
      let distance = 0;
      for (
        let node = row === root ? root : row.parentElement;
        node && !node.matches("body, html");
        node = node.parentElement, distance++
      ) {
        if (forbidden(node) || (node !== panel && !panel.contains(node))) break;
        const previous = ancestors.get(node);
        ancestors.set(node, Math.min(previous ?? Infinity, distance));
        if (node === panel) break;
      }
    }
    if (!ancestors.has(root)) ancestors.set(root, 0);
    const candidates = [];
    for (const [element, distance] of ancestors) {
      if (!visible(element) || forbidden(element)) continue;
      const overflow =
        element.ownerDocument.defaultView.getComputedStyle(element).overflowY;
      // Unlike hidden, clip never creates a programmatically scrollable box.
      if (overflow === "clip") continue;
      const coveredRows = rows.filter((row) => element.contains(row)).length;
      const coverage = rows.length ? coveredRows / rows.length : 1;
      if (coverage < 0.5) continue;
      const inside = root === element || root.contains(element);
      const explicit = /^(?:auto|scroll|overlay|hidden)$/.test(overflow);
      const overflowing =
        element.clientHeight > 0 &&
        element.scrollHeight > element.clientHeight + 1;
      const semantic = element.matches(
        '[role="list"], [role="grid"], [data-testid="participants-list"], [data-testid="group-participants"]',
      );
      if (!overflowing && !explicit && element !== root) continue;
      const score =
        (overflowing ? (explicit || !overflow ? 200 : 80) : 0) +
        (inside ? 60 : 0) +
        Math.round(coverage * 40) +
        (semantic ? 20 : 0) +
        (explicit ? 10 : 0) +
        12 / (distance + 1);
      candidates.push({
        element,
        score,
        coverage,
        coveredRows,
        inside,
        overflowing,
        overflow,
      });
    }
    // Wrappers may scroll their own headers while the nested list recycles
    // participant rows. Prefer the nested scroll box when it covers most rows;
    // runtime progress checks can still choose the wrapper as an alternative.
    for (const candidate of candidates) {
      if (
        candidates.some(
          (nested) =>
            nested !== candidate &&
            nested.overflowing &&
            /^(?:auto|scroll|overlay|hidden)$/.test(nested.overflow) &&
            candidate.element.contains(nested.element),
        )
      )
        candidate.score -= 50;
    }
    return candidates.sort((left, right) => right.score - left.score);
  }

  function findScroll(root, panel) {
    return scrollCandidates(root, panel)[0]?.element || root;
  }

  function groupAnchor(document, panel) {
    const selector =
      '#main header [data-testid="conversation-info-header-chat-title"], #main header span[title], [data-testid="conversation-header"] span[title], #main header [dir="auto"], [data-testid="group-info-title"], [data-testid="group-title"]';
    for (const element of document.querySelectorAll(selector)) {
      // A member modal can mark the background header aria-hidden/inert while
      // it still identifies the current group. Keep validating its DOM identity.
      if (!displayed(element)) continue;
      const value = clean(element.getAttribute("title") || element.textContent);
      if (value && !MEMBER.test(value) && !INFO.test(value))
        return { element, value };
    }
    return null;
  }

  function expansionControls(panel, root, marker) {
    const labels = new Set([
      ...matching(panel, VIEW_ALL),
      ...[...panel.querySelectorAll("[aria-label]")].filter(
        (node) =>
          visible(node) &&
          VIEW_ALL.test(clean(node.getAttribute("aria-label"))),
      ),
    ]);
    const boundaries = marker
      ? [
          ...panel.querySelectorAll('h1, h2, h3, h4, [role="heading"]'),
          ...matching(panel, END),
        ].filter(
          (node) =>
            visible(node) &&
            !node.closest(ROW_BOUNDARY) &&
            !VIEW_ALL.test(clean(node.textContent)) &&
            node !== marker &&
            !node.contains(marker) &&
            !marker.contains(node),
        )
      : [];
    return [
      ...new Set(
        [...labels]
          .filter((label) => {
            if (!marker) return root.contains(label);
            return (
              follows(label, marker) &&
              !boundaries.some(
                (boundary) =>
                  follows(boundary, marker) && follows(label, boundary),
              )
            );
          })
          .map((label) =>
            label.closest('button, [role="button"], [tabindex="0"]'),
          ),
      ),
    ].filter(
      (control) =>
        control && panel.contains(control) && !control.contains(marker || root),
    );
  }

  function makeContext(document, panel, root, marker, heading, options = {}) {
    const anchor = groupAnchor(document, panel);
    const candidates = scrollCandidates(root, panel);
    const avoided = new Set(options.avoidScrollElements || []);
    const selected = candidates.find(({ element }) => !avoided.has(element));
    if (!selected && avoided.size) return null;
    const context = {
      root,
      expectedCount:
        Math.max(
          0,
          ...[
            dialogLabel(panel),
            ...matching(panel, MEMBER)
              .filter((label) => !label.closest(ROW_BOUNDARY))
              .flatMap((label) => [
                label.textContent,
                label.parentElement?.textContent,
              ]),
          ]
            .map(clean)
            .filter((text) => MEMBER.test(text))
            .map((text) =>
              Number((text.match(/[\d.,]+/) || ["0"])[0].replace(/[.,]/g, "")),
            ),
        ) || null,
      scrollElement: selected?.element || root,
      scrollCandidateCount: candidates.length,
      groupName:
        anchor?.value ||
        clean(panel.getAttribute("data-group-name")) ||
        "Grup WhatsApp",
      description: marker
        ? "Bagian anggota di Info grup"
        : "Daftar anggota grup",
    };
    const controls = expansionControls(panel, root, marker);
    const scroll = context.scrollElement;
    context.scrollScope =
      root === scroll || root.contains(scroll) ? "participants" : "outer_panel";
    context.isPreview =
      controls.length > 0 ||
      Boolean(
        marker &&
        context.expectedCount > participantRows(root).length &&
        (context.scrollScope === "outer_panel" ||
          scroll.scrollHeight <= scroll.clientHeight + 3),
      );
    states.set(context, {
      document,
      panel,
      root,
      marker,
      heading,
      anchor,
      anchorHeader: anchor?.element.closest("header") || null,
      avatar:
        anchor?.element
          .closest("header")
          ?.querySelector("img")
          ?.getAttribute("src") || "",
      groupAttribute: panel.getAttribute("data-group-name"),
      label: marker ? "" : dialogLabel(panel),
      controls,
      scrollCandidates: candidates,
    });
    return context;
  }

  function refreshParticipantContext(context, options = {}) {
    const state = states.get(context);
    if (!state || !isGroupContextCurrent(context)) return null;
    let current = context;
    if (!isContextValid(current)) {
      try {
        current = findParticipantContext(state.document, {
          allowPreview: true,
        });
      } catch {
        return null;
      }
      // Reacquisition must still refer to the original group header. Equal
      // participant counts or matching panel dimensions are not identity proof.
      if (
        !isGroupContextCurrent(context) ||
        current.groupName !== context.groupName
      )
        return null;
    }
    const live = states.get(current);
    const refreshed = makeContext(
      live.document,
      live.panel,
      live.root,
      live.marker,
      live.heading,
      options,
    );
    if (!refreshed) return null;
    refreshed.expectedCount ||= current.expectedCount || context.expectedCount;
    if (verifiedLists.get(live.document) === current && !refreshed.isPreview)
      verifiedLists.set(live.document, refreshed);
    return refreshed;
  }

  function beginParticipantScan(document) {
    transitions.delete(document);
    const cached = verifiedLists.get(document);
    verifiedLists.delete(document);
    if (!cached || !isContextValid(cached)) return;
    const state = states.get(cached);
    if (matching(state.root, INFO).some((node) => !node.closest(ROW_BOUNDARY)))
      return;
    const refreshed = makeContext(
      document,
      state.panel,
      state.root,
      state.marker,
      state.heading,
    );
    refreshed.expectedCount ||= cached.expectedCount;
    if (!refreshed.isPreview) verifiedLists.set(document, refreshed);
  }

  function findParticipantContext(document, { allowPreview = false } = {}) {
    const verified = verifiedLists.get(document);
    if (verified) {
      if (isContextValid(verified)) return verified;
      verifiedLists.delete(document);
    }
    const accept = (context) => {
      if (context.isPreview && !allowPreview)
        throw new Error(
          "Daftar Info grup masih berupa pratinjau. Klik Lihat semua / View all atau jumlah anggota untuk membuka daftar anggota lengkap.",
        );
      return context;
    };
    for (const dialog of [
      ...document.querySelectorAll('[role="dialog"], dialog[open]'),
    ].reverse()) {
      if (
        visible(dialog) &&
        !forbidden(dialog) &&
        dialogLabel(dialog) &&
        !matching(dialog, INFO).length
      )
        return accept(makeContext(document, dialog, dialog, null, null));
    }
    // WhatsApp can open the member drawer without a dialog role. A dedicated
    // member heading and bounded participant rows are still required.
    for (const heading of matching(document, MEMBER).reverse()) {
      if (
        heading.closest(ROWS) ||
        /^\d/.test(clean(heading.textContent)) ||
        (!heading.matches('h1, h2, [role="heading"]') &&
          !heading.closest("header"))
      )
        continue;
      let candidate = null;
      for (
        let panel = heading.parentElement;
        panel && !panel.matches("body, html");
        panel = panel.parentElement
      ) {
        if (forbidden(panel)) break;
        if (matching(panel, INFO).length) {
          candidate = null;
          break;
        }
        if (
          participantRows(panel).some(
            (row) => !row.contains(heading) && follows(row, heading),
          )
        )
          candidate = makeContext(document, panel, panel, null, null);
        if (
          candidate &&
          panel.matches('aside, [data-testid="drawer-right"], [role="region"]')
        )
          break;
      }
      if (candidate) return accept(candidate);
    }
    for (const heading of matching(document, INFO).reverse()) {
      let candidate = null;
      for (
        let panel = heading.parentElement;
        panel && !panel.matches("body, html");
        panel = panel.parentElement
      ) {
        if (forbidden(panel)) break;
        const markers = matching(panel, MEMBER).filter(
          (marker) =>
            marker !== heading &&
            follows(marker, heading) &&
            !marker.closest('[role="listitem"], [role="row"]'),
        );
        for (const marker of markers) {
          const root = section(panel, marker);
          if (root) {
            candidate = makeContext(document, panel, root, marker, heading);
            break;
          }
        }
        if (
          candidate &&
          panel.matches('aside, [role="dialog"], [data-testid="drawer-right"]')
        )
          break;
      }
      if (candidate) return accept(candidate);
    }
    throw new Error(
      "Buka grup, klik nama grup, lalu buka daftar semua anggota melalui Lihat semua / View all. Biarkan panel Anggota grup atau Participants terbuka.",
    );
  }

  function isContextValid(context) {
    const state = states.get(context);
    if (!state) return false;
    const { panel, root, marker, heading, anchor } = state;
    if (
      context.root !== root ||
      !visible(panel) ||
      !visible(root) ||
      !panel.contains(root) ||
      forbidden(panel)
    )
      return false;
    if (!marker && dialogLabel(panel) !== state.label) return false;
    if (
      marker &&
      (!visible(heading) ||
        !INFO.test(clean(heading.textContent)) ||
        !visible(marker) ||
        !MEMBER.test(clean(marker.textContent)) ||
        !root.contains(marker))
    )
      return false;
    if (panel.getAttribute("data-group-name") !== state.groupAttribute)
      return false;
    if (
      anchor &&
      (!displayed(anchor.element) ||
        clean(
          anchor.element.getAttribute("title") || anchor.element.textContent,
        ) !== anchor.value)
    )
      return false;
    if (anchor && !isGroupContextCurrent(context)) return false;
    return true;
  }

  function collectParticipantEntries(context, defaultCountryCode = "62") {
    if (!isContextValid(context))
      throw new Error(
        "Panel anggota berubah atau tertutup. Buka kembali daftar anggota grup dan mulai ulang.",
      );
    const state = states.get(context);
    const boundaries = state.marker
      ? matching(state.root, END).filter((node) => follows(node, state.marker))
      : [];
    const result = [];
    const candidates = participantRows(state.root);
    for (const row of candidates) {
      if (
        candidates.some(
          (outer) =>
            outer !== row &&
            outer.contains(row) &&
            identity(outer) === identity(row),
        )
      )
        continue;
      if (
        state.marker &&
        (row.contains(state.marker) || !follows(row, state.marker))
      )
        continue;
      if (
        boundaries.some(
          (boundary) =>
            row === boundary ||
            row.contains(boundary) ||
            follows(row, boundary),
        )
      )
        continue;
      const { primary, phone, name, nameNode } = readIdentity(
        row,
        defaultCountryCode,
      );
      if (
        !phone &&
        (!name ||
          /^(?:you|anda|add member|add participant|tambah anggota|tambah peserta|view all|lihat semua)$/iu.test(
            name,
          ))
      )
        continue;
      const admin =
        hasAdminMarker(row) ||
        matching(row, ADMIN).some(
          (badge) =>
            !primary.contains(badge) &&
            !badge.contains(primary) &&
            badge !== nameNode &&
            !nameNode?.contains(badge) &&
            !secondary(badge, row),
        );
      const position =
        row.getAttribute("aria-posinset") ||
        row.getAttribute("data-index") ||
        Math.round(
          row.getBoundingClientRect().top -
            context.scrollElement.getBoundingClientRect().top +
            context.scrollElement.scrollTop,
        );
      const identityText = clean(
        primary.getAttribute("title") || primary.textContent,
      );
      result.push({
        element: row,
        primary,
        identityText,
        key: `row:${position}:${identityText}`,
        phone,
        name,
        role: admin ? "Admin" : "Member",
        numberStatus: phone ? "Dari daftar" : "Belum terbaca",
      });
    }
    return result;
  }

  function collectParticipants(context, defaultCountryCode = "62") {
    const result = new Map();
    for (const entry of collectParticipantEntries(
      context,
      defaultCountryCode,
    )) {
      if (!entry.phone) continue;
      const old = result.get(entry.phone);
      result.set(entry.phone, {
        phone: entry.phone,
        name: old?.name || entry.name,
        role:
          old?.role === "Admin" || entry.role === "Admin" ? "Admin" : "Member",
        numberStatus: "Dari daftar",
      });
    }
    return [...result.values()];
  }

  function isGroupContextCurrent(context) {
    const state = states.get(context);
    if (!state?.anchor) return false;
    const { element, value } = state.anchor;
    const live = groupAnchor(state.document);
    const header = element.closest("header");
    const avatar = header?.querySelector("img")?.getAttribute("src") || "";
    return (
      displayed(element) &&
      live?.element === element &&
      live.value === value &&
      header === state.anchorHeader &&
      avatar === state.avatar &&
      clean(element.getAttribute("title") || element.textContent) === value
    );
  }

  function expandParticipantList(context) {
    if (!isGroupContextCurrent(context)) return false;
    const state = states.get(context);
    const controls = state
      ? expansionControls(state.panel, state.root, state.marker)
      : [];
    if (state) state.controls = controls;
    if (isContextValid(context) && controls.length === 1) {
      controls[0].scrollIntoView?.({ block: "nearest" });
      controls[0].click();
      return true;
    }
    for (const heading of matching(
      context.root.ownerDocument,
      INFO,
    ).reverse()) {
      for (
        let panel = heading.parentElement;
        panel && !panel.matches("body, html");
        panel = panel.parentElement
      ) {
        if (forbidden(panel)) break;
        for (const marker of matching(panel, MEMBER)) {
          const memberSection = section(panel, marker);
          if (!memberSection) continue;
          const controls = expansionControls(panel, memberSection, marker);
          if (controls.length === 1) {
            controls[0].scrollIntoView?.({ block: "nearest" });
            controls[0].click();
            return true;
          }
        }
      }
    }
    return false;
  }

  async function openFullParticipantList(context, options = {}) {
    if (!context.isPreview) return context;
    const assertCurrent = () => {
      if (options.signal?.aborted || options.isCurrent?.() === false)
        throw new DOMException("Pemindaian dihentikan.", "AbortError");
      if (!isGroupContextCurrent(context))
        throw new Error(
          "Grup berubah saat membuka daftar anggota. Buka kembali grup dan mulai ulang.",
        );
    };
    assertCurrent();
    const document = context.root.ownerDocument;
    const before = participantCandidates(document);
    const beforeRows = new Set(before.flatMap(({ rows }) => rows));
    const originalScroller = {
      element: context.scrollElement,
      total: context.scrollElement.scrollHeight,
      height: context.scrollElement.clientHeight,
    };
    const gainedScroll = (scroll) =>
      scroll.clientHeight > 0 &&
      scroll.scrollHeight > scroll.clientHeight + 3 &&
      (scroll !== originalScroller.element ||
        scroll.scrollHeight > originalScroller.total + 3 ||
        scroll.clientHeight < originalScroller.height - 3);
    const progress = {
      clicked: false,
      recognizedByHeading: false,
      candidatePanels: 0,
      candidateRows: 0,
      recognizedAfterClick: false,
      recognizedExisting: false,
      discoveryPasses: 0,
    };
    transitions.set(document, progress);
    const previewPhones = new Set(
      collectParticipantEntries(context)
        .map((entry) => entry.phone)
        .filter(Boolean),
    );
    const hasParticipantScroll = (panel, scroll) =>
      (panel === scroll || panel.contains(scroll)) &&
      scroll.clientHeight > 0 &&
      scroll.scrollHeight > scroll.clientHeight + 3;
    const related = before.filter(
      ({ panel, rows, scroll }) =>
        panel !== context.root &&
        !panel.contains(context.root) &&
        !context.root.contains(panel) &&
        (hasParticipantScroll(panel, scroll) ||
          (context.expectedCount && rows.length >= context.expectedCount)) &&
        new Set(
          rows
            .map((row) => readIdentity(row, "62").phone)
            .filter((phone) => previewPhones.has(phone)),
        ).size >= 2,
    );
    const relatedOuter = related.filter(
      ({ panel }) =>
        !related.some(
          (other) => other.panel !== panel && other.panel.contains(panel),
        ),
    );
    if (relatedOuter.length === 1) {
      const panel = relatedOuter[0].panel;
      const expanded = makeContext(document, panel, panel, null, null);
      expanded.expectedCount ||= context.expectedCount;
      if (!expanded.isPreview && expanded.groupName === context.groupName) {
        progress.recognizedExisting = true;
        verifiedLists.set(document, expanded);
        return expanded;
      }
    }
    let opened = false,
      bottomChecks = 0;
    while (!opened) {
      assertCurrent();
      if (!isContextValid(context))
        throw new Error(
          "Panel Info grup berubah saat mencari daftar lengkap. Hasil sementara tetap tersedia.",
        );
      progress.discoveryPasses++;
      opened = expandParticipantList(context);
      if (opened) break;
      const state = states.get(context);
      const control = state?.marker?.closest(
        'button, [role="button"], [tabindex="0"]',
      );
      if (
        control &&
        state.panel.contains(control) &&
        MEMBER.test(clean(control.textContent))
      ) {
        control.scrollIntoView?.({ block: "nearest" });
        control.click();
        opened = true;
        break;
      }
      // Some Info layouts mount the member footer only after the surrounding
      // Info panel is scrolled. Its overflow is not a full participant list.
      const scroller = context.scrollElement;
      if (
        !state.marker ||
        context.scrollScope !== "outer_panel" ||
        !scroller ||
        scroller.scrollHeight <= scroller.clientHeight + 3
      )
        break;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3;
      if (atBottom && ++bottomChecks >= 3) break;
      const previous = scroller.scrollTop;
      scroller.scrollTop = Math.min(
        previous + Math.max(1, scroller.clientHeight * 0.8),
        scroller.scrollHeight,
      );
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      if (!atBottom && Math.abs(scroller.scrollTop - previous) < 1) break;
      await new Promise((resolve) => setTimeout(resolve, atBottom ? 300 : 150));
    }
    if (!opened)
      throw new Error(
        `Daftar baru menampilkan ${participantRows(context.root).length}${context.expectedCount ? " dari " + context.expectedCount : ""} anggota. Klik Lihat semua atau jumlah anggota di WhatsApp untuk membuka daftar lengkap, lalu pindai ulang.`,
      );
    progress.clicked = true;
    const started = Date.now();
    while (Date.now() - started < (options.timeoutMs || 5000)) {
      assertCurrent();
      try {
        const expanded = findParticipantContext(document);
        if (expanded.groupName !== context.groupName)
          throw new Error("Nama grup berubah saat membuka daftar anggota.");
        progress.recognizedByHeading = true;
        verifiedLists.set(document, expanded);
        return expanded;
      } catch (error) {
        if (!/pratinjau|Buka grup/.test(error.message)) throw error;
      }
      // The full member overlay can have no known heading/dialog label. Only
      // discover it after the verified member-list action, inside the same group.
      const previewStillPresent = [...beforeRows].some(
        (row) => context.root.contains(row) && visible(row),
      );
      const grewInPlace = (panel, scroll) =>
        (panel === context.root || context.root.contains(panel)) &&
        gainedScroll(scroll);
      const candidates = participantCandidates(document).filter(
        ({ panel, rows, scroll }) =>
          ((panel !== context.root && !panel.contains(context.root)) ||
            !previewStillPresent ||
            grewInPlace(panel, scroll)) &&
          (rows.some((row) => !beforeRows.has(row)) ||
            grewInPlace(panel, scroll)) &&
          (hasParticipantScroll(panel, scroll) ||
            (context.expectedCount && rows.length >= context.expectedCount)),
      );
      const outer = candidates.filter(
        ({ panel }) =>
          !candidates.some(
            (other) => other.panel !== panel && other.panel.contains(panel),
          ),
      );
      progress.candidatePanels = outer.length;
      progress.candidateRows = Math.max(
        0,
        ...outer.map(({ rows }) => rows.length),
      );
      if (outer.length === 1) {
        const { panel } = outer[0];
        const expanded = makeContext(document, panel, panel, null, null);
        expanded.expectedCount ||= context.expectedCount;
        if (grewInPlace(panel, expanded.scrollElement))
          expanded.isPreview = false;
        if (!expanded.isPreview && expanded.groupName === context.groupName) {
          progress.recognizedAfterClick = true;
          verifiedLists.set(document, expanded);
          return expanded;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      "Panel daftar lengkap belum dikenali setelah Lihat semua diklik. Nomor yang sudah terbaca tetap disimpan sebagai hasil sementara.",
    );
  }

  function participantCandidates(document) {
    const panels = new Set();
    for (const seed of document.querySelectorAll(ROW_BOUNDARY)) {
      if (forbidden(seed) || !visible(seed) || !identity(seed)) continue;
      for (
        let panel = seed.parentElement;
        panel && !panel.matches("body, html");
        panel = panel.parentElement
      ) {
        if (panels.has(panel)) break;
        if (forbidden(panel) || matching(panel, INFO).length) break;
        if (panel.closest('[role="menu"]')) break;
        const contactHeading = matching(
          panel,
          /^(?:contact info|info kontak|info kontak bisnis|business info|add members?|add participants?|tambah anggota|tambah peserta|forward message|teruskan pesan)$/iu,
        ).some((label) => !label.closest(ROW_BOUNDARY));
        if (contactHeading) break;
        panels.add(panel);
        if (
          panel.matches('aside, [role="dialog"], [data-testid="drawer-right"]')
        )
          break;
      }
    }
    return [...panels].flatMap((panel) => {
      const rows = participantRows(panel);
      return rows.length >= 2
        ? [{ panel, rows, scroll: findScroll(panel, panel) }]
        : [];
    });
  }

  function isParticipantLoading(context) {
    return (
      isContextValid(context) &&
      [
        context.root,
        ...context.root.querySelectorAll(
          '[role="progressbar"], [aria-busy="true"], [data-testid="spinner"], [data-icon="spinner"]',
        ),
      ].some(
        (element) =>
          visible(element) &&
          element.matches(
            '[role="progressbar"], [aria-busy="true"], [data-testid="spinner"], [data-icon="spinner"]',
          ),
      )
    );
  }
  function describeParticipantContext(context) {
    const entries = collectParticipantEntries(context);
    const nodeInfo = (node, depth = 0) => {
      const text = clean(node.getAttribute("title") || node.textContent);
      return {
        tag: node.tagName,
        role: node.getAttribute("role"),
        testid: node.getAttribute("data-testid"),
        dir: node.getAttribute("dir"),
        valueType: api.normalizePhone(text)
          ? "phone"
          : /^~/.test(text)
            ? "pushname"
            : ADMIN.test(text)
              ? "admin-label"
              : "other",
        children:
          depth < 6
            ? [...node.children]
                .slice(0, 8)
                .map((child) => nodeInfo(child, depth + 1))
            : undefined,
      };
    };
    const scroll = context.scrollElement;
    return {
      version: "1.8.0",
      isPreview: context.isPreview,
      scrollScope: context.scrollScope,
      scrollDiscovery: {
        candidates: states.get(context).scrollCandidates.map((candidate) => ({
          selected: candidate.element === context.scrollElement,
          tag: candidate.element.tagName,
          role: candidate.element.getAttribute("role"),
          score: Math.round(candidate.score),
          coveredRows: candidate.coveredRows,
          scope: candidate.inside ? "participants" : "outer_panel",
          height: candidate.element.clientHeight,
          totalHeight: candidate.element.scrollHeight,
          overflowY: candidate.overflow,
        })),
      },
      expansionControls: states.get(context).controls.length,
      transition: transitions.get(context.root.ownerDocument) || null,
      expectedCount: context.expectedCount,
      renderedRows: entries.length,
      visiblePhones: entries.filter((entry) => entry.phone).length,
      visibleAdmins: entries.filter((entry) => entry.role === "Admin").length,
      root: {
        tag: context.root.tagName,
        role: context.root.getAttribute("role"),
      },
      scroll: {
        tag: scroll.tagName,
        role: scroll.getAttribute("role"),
        height: scroll.clientHeight,
        totalHeight: scroll.scrollHeight,
        top: scroll.scrollTop,
        overflowY:
          scroll.ownerDocument.defaultView.getComputedStyle(scroll).overflowY,
      },
      rows: entries.slice(0, 3).map((entry) => nodeInfo(entry.element)),
    };
  }
  Object.assign(api, {
    findParticipantContext,
    beginParticipantScan,
    refreshParticipantContext,
    collectParticipants,
    collectParticipantEntries,
    isContextValid,
    isGroupContextCurrent,
    expandParticipantList,
    openFullParticipantList,
    isParticipantLoading,
    describeParticipantContext,
    participantUI: { visible, matching, forbidden },
  });
})();

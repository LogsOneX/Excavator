/* A saved name is resolved only through the contact UI opened from that exact row. */
(() => {
  "use strict";
  const tools = globalThis.WAGroupTools;
  if (!tools?.participantUI || tools.resolveParticipantPhone) return;
  const { visible, matching, forbidden } = tools.participantUI;
  const clean = (value) => tools.cleanText(value).replace(/\s+/g, " ");
  const CONTACT = /^(?:contact info(?:rmation)?|info(?:rmasi)? kontak)$/iu;
  const PHONE =
    /^(?:phone(?: number)?|nomor(?: telepon| ponsel| whatsapp)?|telepon)$/iu;
  const ABOUT =
    /^(?:about|tentang|media, links and docs|media, tautan, dan dokumen|groups in common|grup yang sama)$/iu;
  const secondary =
    '[data-testid*="about"], [data-testid*="status"], [data-testid="cell-frame-secondary"], [data-testid*="groups-in-common"]';
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function contactPanels(document) {
    const panels = new Set();
    for (const heading of matching(document, CONTACT)) {
      for (
        let panel = heading.parentElement;
        panel && !panel.matches("body, html");
        panel = panel.parentElement
      ) {
        if (forbidden(panel)) break;
        if (
          panel.matches(
            '[role="dialog"], aside, [data-testid="contact-info-drawer"], [data-testid="drawer-right"]',
          ) ||
          panel.querySelector(
            '[data-testid="contact-info-name"], [data-testid="contact-info-phone"], [data-testid="contact-info-header"], a[href^="tel:"]',
          )
        ) {
          panels.add(panel);
          break;
        }
        // The first card after the contact-info header is a supported semantic fallback.
        if (
          panel.querySelector('h2, [data-testid="contact-info-name"]') &&
          !panel.contains(heading.closest("h2"))
        ) {
          panels.add(panel);
          break;
        }
      }
    }
    return [...panels].filter(
      (panel) =>
        visible(panel) &&
        ![...panels].some((other) => other !== panel && panel.contains(other)),
    );
  }

  function contactName(panel, expectedName) {
    for (const element of panel.querySelectorAll(
      '[data-testid="contact-info-name"], [data-testid="contact-info-header"] [dir="auto"], h2 [dir="auto"], h2',
    )) {
      if (!visible(element) || element.closest(secondary)) continue;
      const name = clean(element.getAttribute("title") || element.textContent);
      if (name && !CONTACT.test(name) && !tools.normalizePhone(name))
        return { element, name };
    }
    for (const element of panel.querySelectorAll(
      'span[title], span[dir="auto"]',
    )) {
      if (!visible(element) || element.closest(secondary)) continue;
      const name = clean(element.getAttribute("title") || element.textContent);
      if (name === clean(expectedName)) return { element, name };
    }
    return null;
  }

  function readContactPhone(panel, expectedName, countryCode = "62") {
    const identity = contactName(panel, expectedName);
    if (
      !identity ||
      identity.name.replace(/^~\s*/, "") !==
        clean(expectedName).replace(/^~\s*/, "")
    )
      return null;
    const candidates = new Set();
    function read(area) {
      for (const node of [
        area,
        ...area.querySelectorAll('span, a[href^="tel:"], [dir="auto"]'),
      ]) {
        if (
          node === identity.element ||
          identity.element.contains(node) ||
          node.contains(identity.element)
        )
          continue;
        if (!visible(node) || node.closest(secondary)) continue;
        const raw = node.matches('a[href^="tel:"]')
          ? node.getAttribute("href").slice(4).split(/[;?]/)[0]
          : node.getAttribute("title") || node.textContent;
        const phone = tools.normalizePhone(clean(raw), countryCode);
        if (phone) candidates.add(phone);
      }
    }
    for (const field of panel.querySelectorAll(
      '[data-testid="contact-info-phone"], [data-testid="phone-number"]',
    ))
      read(field);
    for (const label of matching(panel, PHONE)) {
      const section =
        label.closest('section, [data-testid="contact-info-field"]') ||
        label.parentElement;
      if (section !== panel && !matching(section, ABOUT).length) read(section);
    }
    for (
      let card = identity.element.parentElement, depth = 0;
      card && card !== panel && depth < 3;
      card = card.parentElement, depth++
    ) {
      if (matching(card, ABOUT).length || matching(card, CONTACT).length) break;
      read(card);
    }
    return candidates.size === 1 ? [...candidates][0] : null;
  }

  function navigationControl(panel) {
    for (const control of panel.querySelectorAll('button, [role="button"]')) {
      if (!visible(control)) continue;
      const text = clean(
        control.getAttribute("aria-label") ||
          control.getAttribute("title") ||
          control.textContent,
      );
      if (
        /^(?:back|kembali|close|tutup)$/iu.test(text) ||
        control.querySelector(
          '[data-icon="back"], [data-icon="x"], [data-icon="x-viewer"]',
        )
      )
        return control;
    }
    return null;
  }

  async function resolveParticipantPhone(context, entry, options = {}) {
    const document = context.root.ownerDocument;
    const originalScroll = context.scrollElement.scrollTop;
    const result = { phone: null, context, reason: "unavailable" };
    let panel = null,
      menu = null,
      interrupted = false,
      expanded = false;
    const interrupt = (event) => {
      if (event.isTrusted) interrupted = true;
    };
    const groupCurrent = () => tools.isGroupContextCurrent(context);
    const assertCurrent = () => {
      if (interrupted || !groupCurrent())
        throw new Error(
          "Grup atau panel berubah saat membaca info kontak. Hasil sementara tetap tersedia.",
        );
      if (options.signal?.aborted || options.isCurrent?.() === false)
        throw new DOMException("Pemindaian dihentikan.", "AbortError");
    };
    async function waitFor(read, timeout = 3000, cleanup = false) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (cleanup) {
          if (interrupted || !groupCurrent()) return null;
        } else assertCurrent();
        const value = read();
        if (value) return value;
        await pause(100);
      }
      return null;
    }
    if (!groupCurrent() || !entry.element?.isConnected) return result;
    if (contactPanels(document).length)
      throw new Error(
        "Tutup Info kontak yang sedang terbuka lalu mulai ulang pemindaian.",
      );
    const originalMenus = new Set(
      [...document.querySelectorAll('[role="menu"]')].filter(visible),
    );
    if (originalMenus.size)
      throw new Error("Tutup menu yang sedang terbuka lalu pindai ulang.");
    document.addEventListener("pointerdown", interrupt, true);
    document.addEventListener("keydown", interrupt, true);
    let failure = null;
    try {
      assertCurrent();
      // Revalidate the exact row. Display names are never used to find another row.
      const currentEntry = tools
        .collectParticipantEntries(context, options.defaultCountryCode)
        .find(
          (item) =>
            item.element === entry.element &&
            item.key === entry.key &&
            item.identityText === entry.identityText,
        );
      if (!currentEntry) return result;
      const control = entry.primary.closest('button, [role="button"]');
      (control && entry.element.contains(control)
        ? control
        : entry.element
      ).click();
      const opened = await waitFor(() => {
        const contact = contactPanels(document)[0];
        if (contact) return { panel: contact };
        const newMenu = [...document.querySelectorAll('[role="menu"]')].find(
          (node) => visible(node) && !originalMenus.has(node),
        );
        return newMenu ? { menu: newMenu } : null;
      }, 1800);
      if (opened?.menu) {
        menu = opened.menu;
        const item = [
          ...menu.querySelectorAll(
            '[role="menuitem"], button, [role="button"]',
          ),
        ].find((node) => {
          const text = clean(node.textContent);
          return (
            visible(node) &&
            (/^(?:view contact|contact info|info kontak|lihat kontak)$/iu.test(
              text,
            ) ||
              text === `View ${entry.name}` ||
              text === `Lihat ${entry.name}`)
          );
        });
        if (item) {
          item.click();
          panel = await waitFor(() => contactPanels(document)[0]);
        }
      } else panel = opened?.panel || null;
      if (panel) {
        result.phone = await waitFor(
          () => readContactPhone(panel, entry.name, options.defaultCountryCode),
          options.timeoutMs || 1800,
        );
        if (result.phone) result.reason = "contact_info";
      }
    } catch (error) {
      failure = error;
    } finally {
      try {
        if (!interrupted && groupCurrent()) {
          if (panel && visible(panel)) {
            const back = navigationControl(panel);
            if (!back)
              throw new Error(
                "Tombol kembali dari Info kontak tidak dikenali. Buka daftar anggota kembali; hasil sementara tetap tersedia.",
              );
            back.click();
          } else if (menu && visible(menu)) {
            menu.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Escape",
                code: "Escape",
                bubbles: true,
              }),
            );
            if (!(await waitFor(() => !visible(menu), 800, true)))
              throw new Error(
                "Menu kontak belum tertutup. Tutup menu dan buka kembali daftar anggota.",
              );
          }
          const restored = await waitFor(
            () => {
              try {
                return tools.findParticipantContext(document);
              } catch {
                if (!expanded) expanded = tools.expandParticipantList(context);
                return null;
              }
            },
            3500,
            true,
          );
          if (!restored || restored.groupName !== context.groupName)
            throw new Error(
              "Daftar anggota belum kembali setelah membaca kontak. Buka daftar anggota dan pindai ulang.",
            );
          restored.scrollElement.scrollTop = originalScroll;
          restored.scrollElement.dispatchEvent(
            new Event("scroll", { bubbles: true }),
          );
          await pause(150);
          result.context = restored;
          options.onContextRestored?.(restored);
        }
      } catch (error) {
        failure ||= error;
      }
      document.removeEventListener("pointerdown", interrupt, true);
      document.removeEventListener("keydown", interrupt, true);
    }
    if (failure) throw failure;
    assertCurrent();
    return result;
  }
  Object.assign(tools, { resolveParticipantPhone, readContactPhone });
})();

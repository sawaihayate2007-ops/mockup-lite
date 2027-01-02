// mockup-lite bridge responder (protocol v1) — DEVELOPMENT ONLY.
//
// When mockup-lite itself is embedded in an iframe (e.g. in its own
// 部品選択 mode, or another Muse space), this lets the parent list this
// app's real controls so the user can pick one and say where to move it.
// Read-only: only control names, roles, rects and (v14) optional
// identification/style (selector, data-component name, data-source-file,
// computed font-size/padding/colour/background) plus (v16) layout context
// (parent display/flex/justify/align/gap/position, previous/next sibling
// control), className, CSS custom properties, selector match count and
// the page scroll position leave the page — never
// input values, or project/feedback contents. The one command accepted
// (v22, 場所を見る) is mockup-lite:navigate {screen, state, scrollX,
// scrollY}: show that screen / restore state and scroll, answered with
// mockup-lite:navigated {ok, screen, state}. This app can only confirm
// the screen it is already on (ホーム / 編集画面 are not switchable
// from here without losing the open project), and it cannot reopen a
// dialog from the bridge, so a different screen or a state that is not
// already showing answers ok:false honestly (with the current state)
// instead of pretending to have moved. v23: the components reply also
// carries state {overlay, tab, expanded, innerScroll} — the open
// dialog's aria-label, the selected tab, expanded controls and inner
// scroll positions by element id; names/ids only, no user data.
// Elements marked data-bridge-skip (project names, app URLs) are excluded.
// Replies go to the requesting parent's origin when that origin is this
// page's own origin, a *.muse.ai host, or localhost. v12: an opaque-
// origin parent reports event.origin "null"; the request is then matched
// by event.source === window.parent and answered to "*" (the payload is
// control names/roles/rects only).
// Remove this file (and its import in main.tsx) before any public release;
// see ~/workspace/mockup-lite-bridge/PROTOCOL.md.

const APP = { name: "mockup-lite", version: "v28" };

function allowedParentOrigin(origin: string): boolean {
  if (origin === window.location.origin) return true;
  if (/^https:\/\/([a-z0-9-]+\.)*muse\.ai$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

function screenName(): string {
  const h1 = document.querySelector("h1")?.textContent?.trim();
  if (h1 === "プロジェクト") return "ホーム";
  return "編集画面";
}

function controlName(el: Element): string {
  const isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  return (
    el.getAttribute("aria-label") ||
    (isInput ? el.getAttribute("placeholder") || "" : el.textContent || "")
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

interface BridgeState {
  overlay: string;
  tab: string;
  expanded: string[];
  innerScroll: { id: string; x: number; y: number }[];
}

function isVisible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

// v23: which small screen / tab / panels are open right now, and the
// inner scroll positions (by element id). App-defined names only.
function collectState(): BridgeState {
  const dialog = Array.from(
    document.querySelectorAll<HTMLElement>("[role='dialog']"),
  ).find((el) => !el.closest("[data-bridge-skip]") && isVisible(el));
  const overlay = dialog
    ? (dialog.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 200)
    : "";
  const tabEl = Array.from(
    document.querySelectorAll<HTMLElement>("[role='tab'][aria-selected='true']"),
  ).find((el) => !el.closest("[data-bridge-skip]") && isVisible(el));
  const expanded: string[] = [];
  for (const el of Array.from(
    document.querySelectorAll<HTMLElement>("[aria-expanded='true']"),
  )) {
    if (el.closest("[data-bridge-skip]") || !isVisible(el)) continue;
    const name = controlName(el);
    if (name && name !== overlay && !expanded.includes(name)) expanded.push(name);
    if (expanded.length >= 50) break;
  }
  const innerScroll: BridgeState["innerScroll"] = [];
  const scrollEls = new Set<HTMLElement>();
  for (const el of Array.from(
    document.querySelectorAll<HTMLElement>("[data-bridge-scroll]"),
  )) {
    scrollEls.add(el);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[id]"))) {
    if (scrollEls.size >= 50) break;
    if (el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4) {
      const overflow = window.getComputedStyle(el).overflowY;
      if (overflow === "auto" || overflow === "scroll") scrollEls.add(el);
    }
  }
  for (const el of scrollEls) {
    if (el.closest("[data-bridge-skip]")) continue;
    const id = (el.getAttribute("data-bridge-scroll") || el.id || "").slice(0, 200);
    if (!id) continue;
    innerScroll.push({ id, x: Math.round(el.scrollLeft), y: Math.round(el.scrollTop) });
    if (innerScroll.length >= 50) break;
  }
  return { overlay, tab: tabEl ? controlName(tabEl) : "", expanded, innerScroll };
}

function sameState(a: BridgeState, b: BridgeState): boolean {
  if (a.overlay !== b.overlay || a.tab !== b.tab) return false;
  const ea = [...a.expanded].sort();
  const eb = [...b.expanded].sort();
  return ea.length === eb.length && ea.every((v, i) => v === eb[i]);
}

function parseState(raw: unknown): BridgeState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  return {
    overlay: name(r.overlay),
    tab: name(r.tab),
    expanded: Array.isArray(r.expanded)
      ? [...new Set(r.expanded.map(name).filter(Boolean))].slice(0, 50)
      : [],
    innerScroll: Array.isArray(r.innerScroll)
      ? r.innerScroll
          .filter(
            (v): v is { id: string; x: number; y: number } =>
              !!v && typeof v === "object" &&
              typeof (v as { id?: unknown }).id === "string" &&
              typeof (v as { x?: unknown }).x === "number" &&
              typeof (v as { y?: unknown }).y === "number",
          )
          .slice(0, 50)
          .map((v) => ({ id: v.id.slice(0, 200), x: Math.round(v.x), y: Math.round(v.y) }))
      : [],
  };
}

function collectComponents() {
  const els = document.querySelectorAll<HTMLElement>(
    "button, [role='button'], select, textarea, input:not([type='hidden']), a[href]",
  );
  const seen = new Map<string, number>();
  const components: {
    id: string;
    name: string;
    role: string;
    rect: { x: number; y: number; width: number; height: number };
    selector?: string;
    componentName?: string;
    sourceFile?: string;
    // v28: exact source location when an app reports it (React Grab
    // trial). This responder has no such data and leaves them unset.
    sourcePath?: string;
    sourceLine?: number;
    sourceColumn?: number;
    style?: {
      fontSize?: string;
      padding?: string;
      color?: string;
      backgroundColor?: string;
    };
    className?: string;
    cssVars?: { name: string; value: string }[];
    selectorCount?: number;
    layout?: {
      parentDisplay: string;
      parentFlexDirection: string;
      parentJustify: string;
      parentAlign: string;
      parentGap: string;
      parentPosition: string;
      prevSiblingId: string;
      prevSiblingName: string;
      nextSiblingId: string;
      nextSiblingName: string;
    };
  }[] = [];
  for (const el of Array.from(els)) {
    if (el.closest("[data-bridge-skip]")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) {
      continue;
    }
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const name = controlName(el);
    if (!name) continue;
    const role =
      el.getAttribute("role") ||
      (el instanceof HTMLSelectElement
        ? "combobox"
        : isInput
          ? "textbox"
          : el instanceof HTMLAnchorElement
            ? "link"
            : "button");
    let id = el.id || el.getAttribute("data-bridge-id") || name;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}#${n}`;
    // v14 optional identification: a stable-ish selector plus any
    // code-side hints the app chose to expose via data attributes.
    const selector = el.id
      ? `#${el.id}`
      : el.getAttribute("aria-label")
        ? `${el.tagName.toLowerCase()}[aria-label="${el.getAttribute("aria-label")}"]`
        : `${el.tagName.toLowerCase()}${Array.from(el.classList)
            .slice(0, 3)
            .map((c) => `.${c}`)
            .join("")}`;
    // v16 layout context: how the parent lays this control out and
    // which controls sit immediately before/after it, so a move
    // instruction can name a structural destination.
    const parent = el.parentElement;
    const parentStyle = parent ? window.getComputedStyle(parent) : null;
    const siblingOf = (dir: "previousElementSibling" | "nextElementSibling") => {
      let sib = el[dir];
      while (sib && !sib.matches("button, [role='button'], select, textarea, input, a[href]")) {
        sib = sib[dir];
      }
      if (!sib || sib.closest("[data-bridge-skip]")) return { id: "", name: "" };
      return {
        id: (sib.id || sib.getAttribute("data-bridge-id") || controlName(sib)).slice(0, 200),
        name: controlName(sib),
      };
    };
    const prevSib = siblingOf("previousElementSibling");
    const nextSib = siblingOf("nextElementSibling");
    // v16 CSS custom properties visible on the element (capped).
    const cssVars: { name: string; value: string }[] = [];
    for (let i = 0; i < style.length && cssVars.length < 12; i++) {
      const prop = style[i];
      if (prop && prop.startsWith("--")) {
        cssVars.push({ name: prop.slice(0, 120), value: style.getPropertyValue(prop).trim().slice(0, 300) });
      }
    }
    let selectorCount: number | undefined;
    try {
      selectorCount = document.querySelectorAll(selector).length;
    } catch {
      selectorCount = undefined;
    }
    components.push({
      id,
      name,
      role,
      rect: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
      selector: selector.slice(0, 500),
      componentName: el.getAttribute("data-component")?.slice(0, 200) || undefined,
      sourceFile: el.getAttribute("data-source-file")?.slice(0, 500) || undefined,
      style: {
        fontSize: style.fontSize,
        padding: style.padding,
        color: style.color,
        backgroundColor: style.backgroundColor,
      },
      className: el.className && typeof el.className === "string" ? el.className.slice(0, 1000) : undefined,
      cssVars: cssVars.length ? cssVars : undefined,
      selectorCount,
      layout: parentStyle
        ? {
            parentDisplay: parentStyle.display,
            parentFlexDirection: parentStyle.flexDirection,
            parentJustify: parentStyle.justifyContent,
            parentAlign: parentStyle.alignItems,
            parentGap: parentStyle.gap,
            parentPosition: parentStyle.position,
            prevSiblingId: prevSib.id,
            prevSiblingName: prevSib.name,
            nextSiblingId: nextSib.id,
            nextSiblingName: nextSib.name,
          }
        : undefined,
    });
    if (components.length >= 200) break;
  }
  return components;
}

export function installBridgeResponder(): void {
  if (window.parent === window) return; // only when embedded
  let parentOrigin: string | null = null;

  const send = (requestId: string | null) => {
    if (!parentOrigin) return;
    window.parent.postMessage(
      {
        type: "mockup-lite:components",
        protocol: 1,
        requestId,
        app: { ...APP, screen: screenName(), url: window.location.href },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
        state: collectState(),
        components: collectComponents(),
      },
      parentOrigin,
    );
  };

  window.addEventListener("message", (e: MessageEvent) => {
    const data = e.data as {
      type?: unknown;
      protocol?: unknown;
      requestId?: unknown;
      screen?: unknown;
      state?: unknown;
      scrollX?: unknown;
      scrollY?: unknown;
    } | null;
    if (!data || typeof data !== "object") return;
    if (
      data.type !== "mockup-lite:request-components" &&
      data.type !== "mockup-lite:navigate"
    ) {
      return;
    }
    if (data.protocol !== 1) return;
    if (e.source !== window.parent) return;
    if (e.origin === "null") {
      parentOrigin = "*";
    } else if (allowedParentOrigin(e.origin)) {
      parentOrigin = e.origin;
    } else {
      return;
    }
    if (data.type === "mockup-lite:navigate") {
      const here = screenName();
      const onScreen = typeof data.screen === "string" && data.screen === here;
      const wanted = parseState(data.state);
      let ok = onScreen;
      if (onScreen) {
        const x = typeof data.scrollX === "number" ? data.scrollX : null;
        const y = typeof data.scrollY === "number" ? data.scrollY : null;
        if (x !== null || y !== null) window.scrollTo(x ?? window.scrollX, y ?? window.scrollY);
        // Restore inner scroll positions by id; a dialog/tab/panel
        // cannot be reopened from here, so a wanted state that is not
        // already showing is ok:false with the current state.
        if (wanted) {
          for (const v of wanted.innerScroll) {
            const el =
              document.querySelector<HTMLElement>(
                `[data-bridge-scroll="${CSS.escape(v.id)}"]`,
              ) ?? document.getElementById(v.id);
            if (el) {
              el.scrollLeft = v.x;
              el.scrollTop = v.y;
            }
          }
          const needsState =
            !!wanted.overlay || !!wanted.tab || wanted.expanded.length > 0;
          if (needsState && !sameState(collectState(), wanted)) ok = false;
        }
      }
      window.parent.postMessage(
        {
          type: "mockup-lite:navigated",
          protocol: 1,
          requestId: typeof data.requestId === "string" ? data.requestId : null,
          ok,
          screen: here,
          state: collectState(),
        },
        parentOrigin,
      );
      return;
    }
    send(typeof data.requestId === "string" ? data.requestId : null);
  });

  // Announce the bridge: to the referrer's origin when it is allowed,
  // otherwise to "*" (name/version only, matched by source on receipt).
  try {
    const refOrigin = document.referrer ? new URL(document.referrer).origin : "";
    window.parent.postMessage(
      { type: "mockup-lite:ready", protocol: 1, app: { ...APP } },
      refOrigin && allowedParentOrigin(refOrigin) ? refOrigin : "*",
    );
  } catch {
    // No usable referrer (opaque-origin parent): announce to "*" — the
    // ready payload is only the app name/version.
    window.parent.postMessage(
      { type: "mockup-lite:ready", protocol: 1, app: { ...APP } },
      "*",
    );
  }

  // Resend (requestId null) when the screen changes or resizes, once a
  // parent has asked. Debounced so typing/dragging doesn't spam.
  let timer = 0;
  const schedule = () => {
    if (!parentOrigin) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => send(null), 400);
  };
  window.addEventListener("resize", schedule);
  // v19: scrolling moves every rect (viewport-relative) and changes
  // the reported scroll position pins record; resend debounced.
  window.addEventListener("scroll", schedule, true);
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "aria-pressed", "aria-expanded", "aria-selected"],
  });
}

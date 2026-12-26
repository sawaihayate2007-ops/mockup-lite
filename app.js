"use strict";
/* mockup-lite GitHub版 v1
   スペース版mockup-liteの中で、mockup-lite自体のデザイン/UIを編集対象にするための画面再現版。
   要望保存などの裏側は持たない。使うのはスペース版のまま。 */
const APP_VERSION = "v1";
const state = {
  screen: "ホーム",        // ホーム / 編集画面
  mode: "操作",            // 操作 / 部品選択
  pencil: false,
  color: "black",
  project: "mockup-lite",
  zoom: 100,
};

const $ = (id) => document.getElementById(id);
const homeScreen = $("homeScreen");
const editorScreen = $("editorScreen");
const feedbackSheet = $("feedbackSheet");

function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 1800);
}
function guide() {
  $("guideText").textContent =
    "今: " + state.screen + (state.pencil ? "／赤入れ" : "／" + state.mode);
}
function showScreen(name) {
  state.screen = name;
  homeScreen.hidden = name !== "ホーム";
  editorScreen.hidden = name !== "編集画面";
  guide();
}
function openEditor(project) {
  state.project = project || "mockup-lite";
  $("editorTitle").textContent = state.project;
  showScreen("編集画面");
}
function setMode(mode) {
  state.mode = mode;
  state.pencil = false;
  $("pencilBtn").setAttribute("aria-pressed", "false");
  $("pencilBtn").classList.remove("active");
  const operate = mode === "操作";
  $("modeOperateBtn").classList.toggle("active", operate);
  $("modeOperateBtn").setAttribute("aria-selected", String(operate));
  $("modeSelectBtn").classList.toggle("active", !operate);
  $("modeSelectBtn").setAttribute("aria-selected", String(!operate));
  $("objectPanel").hidden = operate;
  guide();
}
function openFeedback() { feedbackSheet.hidden = false; }
function closeFeedback() { feedbackSheet.hidden = true; }

document.querySelectorAll(".open-project").forEach((btn) => {
  btn.addEventListener("click", () => openEditor(btn.dataset.project));
});
$("newProjectBtn").addEventListener("click", () => openEditor("新規プロジェクト"));
$("importBtn").addEventListener("click", () => toast("読み込みはスペース版で行う"));
$("feedbackListBtn").addEventListener("click", openFeedback);
$("feedbackBtn").addEventListener("click", openFeedback);
$("feedbackCloseBtn").addEventListener("click", closeFeedback);
$("feedbackPlaceBtn").addEventListener("click", () => { closeFeedback(); openEditor(state.project); });
feedbackSheet.addEventListener("click", (e) => { if (e.target === feedbackSheet) closeFeedback(); });

$("backBtn").addEventListener("click", () => showScreen("ホーム"));
$("modeOperateBtn").addEventListener("click", () => setMode("操作"));
$("modeSelectBtn").addEventListener("click", () => setMode("部品選択"));
$("pencilBtn").addEventListener("click", () => {
  state.pencil = !state.pencil;
  $("pencilBtn").setAttribute("aria-pressed", String(state.pencil));
  $("pencilBtn").classList.toggle("active", state.pencil);
  guide();
});
$("eraserBtn").addEventListener("click", () => toast("消しゴム"));
$("colorBlackBtn").addEventListener("click", () => setColor("black"));
$("colorRedBtn").addEventListener("click", () => setColor("red"));
function setColor(color) {
  state.color = color;
  $("colorBlackBtn").classList.toggle("active", color === "black");
  $("colorRedBtn").classList.toggle("active", color === "red");
}
$("undoBtn").addEventListener("click", () => toast("元に戻す"));
$("redoBtn").addEventListener("click", () => toast("やり直す"));
$("guideFoldBtn").addEventListener("click", () => { $("guidePill").style.display = "none"; });
$("panelFoldBtn").addEventListener("click", () => { $("objectPanel").hidden = true; });
["panelDuplicateBtn", "panelDeleteBtn", "panelFrontBtn", "panelBackBtn"].forEach((id) => {
  $(id).addEventListener("click", () => toast($(id).textContent));
});
$("frameOrientationBtn").addEventListener("click", () => {
  const frame = $("screenFrame");
  frame.classList.toggle("landscape");
  $("frameOrientationBtn").textContent = frame.classList.contains("landscape") ? "縦向き" : "横向き";
});
$("frameSizeBtn").addEventListener("click", () => toast("画面枠の大きさ"));
$("zoomInBtn").addEventListener("click", () => setZoom(state.zoom + 10));
$("zoomOutBtn").addEventListener("click", () => setZoom(state.zoom - 10));
function setZoom(z) {
  state.zoom = Math.max(50, Math.min(200, z));
  $("zoomPct").textContent = state.zoom + "%";
  $("screenFrame").style.transform = "scale(" + state.zoom / 100 + ")";
}
["mockPrimaryBtn", "mockSecondaryBtn", "mockOpenBtn"].forEach((id) => {
  $(id).addEventListener("click", () => toast($(id).textContent));
});
guide();

/* ============================================================
   mockup-lite 連携口（bridge）
   開発用。発売・公開する時はこのブロックごと外す。
   原則読み取り専用。渡すのは部品の名前・役割・位置・大きさと
   見た目の現在値・状態の名前だけ。利用者データは渡さない。
   親からの命令は画面・状態の移動（navigate）だけを受け付ける。
   仕様: workspace/mockup-lite-bridge/PROTOCOL.md
   ============================================================ */
(function mockupLiteBridge() {
  const ALLOWED_ORIGIN = /^hatch-spaces:\/\/[a-z0-9-]+\.metaaivm\.com$/;
  const ALLOWED_HTTPS = /^https:\/\/([a-z0-9-]+\.)*muse\.ai$/;
  const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  let gotRequest = false;

  function originAllowed(origin) {
    return origin === "null" || ALLOWED_ORIGIN.test(origin) ||
      ALLOWED_HTTPS.test(origin) || LOCAL.test(origin);
  }
  function replyTarget(origin) {
    // 不透明オリジン例外（本人承認）: 親の素性が見えない時は "*" で返す
    return origin === "null" ? "*" : origin;
  }
  function currentState() {
    return {
      overlay: feedbackSheet.hidden ? "" : "要望シート",
      tab: state.screen === "編集画面" ? state.mode : "",
      expanded: $("objectPanel").hidden ? [] : ["部品パネル"],
      innerScroll: [{
        id: "canvas",
        x: Math.round($("canvas").scrollLeft || 0),
        y: Math.round($("canvas").scrollTop || 0),
      }],
    };
  }
  function selectorFor(el) {
    if (el.id) return "#" + el.id;
    const cls = (el.className && typeof el.className === "string")
      ? "." + el.className.trim().split(/\s+/).join(".") : "";
    return el.tagName.toLowerCase() + cls;
  }
  function cssVarsFor(el) {
    const vars = {};
    const cs = getComputedStyle(el);
    ["--accent", "--ink", "--muted", "--line", "--surface", "--canvas", "--red"].forEach((name) => {
      const v = cs.getPropertyValue(name).trim();
      if (v) vars[name] = v;
    });
    return vars;
  }
  function siblingInfo(el) {
    const info = (s) => s ? {
      id: s.id || "",
      name: (s.getAttribute && (s.getAttribute("aria-label") || s.textContent || "").trim().slice(0, 40)) || "",
    } : null;
    return { prevSibling: info(el.previousElementSibling), nextSibling: info(el.nextElementSibling) };
  }
  function collectComponents() {
    const els = document.querySelectorAll(
      "button, input, select, a[href], [role='button'], [role='tab']");
    const out = [];
    els.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.bottom < 0 || rect.right < 0 ||
          rect.top > innerHeight || rect.left > innerWidth) return;
      if (el.closest("[hidden]")) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const parent = el.parentElement;
      const pcs = parent ? getComputedStyle(parent) : null;
      const selector = selectorFor(el);
      let selectorCount = 1;
      try { selectorCount = document.querySelectorAll(selector).length; } catch (e) { /* そのまま */ }
      out.push({
        id: el.id || selector,
        name: el.getAttribute("aria-label") ||
          (el.tagName === "INPUT" ? (el.placeholder || "") : (el.textContent || "").trim().slice(0, 60)),
        role: el.getAttribute("role") ||
          (el.tagName === "INPUT" ? "input" : el.tagName.toLowerCase()),
        rect: {
          x: Math.round(rect.x), y: Math.round(rect.y),
          width: Math.round(rect.width), height: Math.round(rect.height),
        },
        style: {
          fontSize: cs.fontSize, padding: cs.padding,
          color: cs.color, backgroundColor: cs.backgroundColor,
        },
        selector: selector,
        selectorCount: selectorCount,
        className: typeof el.className === "string" ? el.className : "",
        cssVars: cssVarsFor(el),
        layout: pcs ? Object.assign({
          parentDisplay: pcs.display,
          flexDirection: pcs.flexDirection,
          justifyContent: pcs.justifyContent,
          alignItems: pcs.alignItems,
          gap: pcs.gap,
          position: cs.position,
        }, siblingInfo(el)) : null,
      });
    });
    return out;
  }
  function sendComponents(origin, requestId) {
    window.parent.postMessage({
      type: "mockup-lite:components",
      protocol: 1,
      requestId: requestId == null ? null : requestId,
      app: { name: "mockup-lite", version: APP_VERSION, screen: state.screen, url: location.href },
      viewport: { width: innerWidth, height: innerHeight },
      state: currentState(),
      components: collectComponents(),
    }, replyTarget(origin));
  }
  function sendReady() {
    if (window.parent === window) return;
    window.parent.postMessage(
      { type: "mockup-lite:ready", protocol: 1, app: { name: "mockup-lite", version: APP_VERSION } },
      "*");
    if (window.top !== window.parent) {
      window.top.postMessage(
        { type: "mockup-lite:ready", protocol: 1, app: { name: "mockup-lite", version: APP_VERSION } },
        "*");
    }
  }
  function navigate(msg) {
    let ok = true;
    if (msg.screen === "ホーム" || msg.screen === "編集画面") {
      showScreen(msg.screen);
    } else if (msg.screen) {
      ok = false;
    }
    const want = msg.state;
    if (want) {
      if (want.overlay === "要望シート") openFeedback();
      else if (want.overlay === "") closeFeedback();
      else if (want.overlay) ok = false;
      if (want.tab === "操作" || want.tab === "部品選択") setMode(want.tab);
      else if (want.tab) ok = false;
      if (Array.isArray(want.innerScroll)) {
        want.innerScroll.forEach((s) => {
          if (s && s.id === "canvas") {
            $("canvas").scrollLeft = s.x || 0;
            $("canvas").scrollTop = s.y || 0;
          }
        });
      }
    }
    if (typeof msg.scrollX === "number") window.scrollTo(msg.scrollX, msg.scrollY || 0);
    return ok;
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || msg.protocol !== 1) return;
    if (!originAllowed(event.origin)) return;
    if (msg.type === "mockup-lite:request-components") {
      gotRequest = true;
      sendComponents(event.origin, msg.requestId);
    } else if (msg.type === "mockup-lite:navigate") {
      const ok = navigate(msg);
      event.source && event.source.postMessage({
        type: "mockup-lite:navigated",
        protocol: 1,
        requestId: msg.requestId,
        ok: ok,
        screen: state.screen,
        state: currentState(),
      }, replyTarget(event.origin));
    }
    // それ以外の操作命令は受け付けない
  });

  sendReady();
  window.addEventListener("load", sendReady);
  let readyCount = 0;
  const readyTimer = setInterval(() => {
    readyCount += 1;
    if (gotRequest || readyCount > 10) { clearInterval(readyTimer); return; }
    sendReady();
  }, 1000);
})();

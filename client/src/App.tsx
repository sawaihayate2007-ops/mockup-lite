import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bytesToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

// v27: height the host shell reserves at the bottom (Muse app tab bar)
// or the device safe area, whichever is larger. Normal-flow content is
// padded by the SDK root, but position:fixed overlays escape that and
// their buttons ended up under the bottom bar. Undefined vars (the
// GitHub版 standalone build) fall back to 0.
const BOTTOM_INSET =
  "max(var(--bottom-padding, 0px), var(--twsa-safe-area-inset-bottom, 0px))";
const dialogBottomPad = { paddingBottom: `calc(1rem + ${BOTTOM_INSET})` };

// mockup-lite v28 — device frames + Apple Pencil sketching + UI components
// + prototype links + feedback pins, saved server-side per project.
// v2 added live URL-embed screen backgrounds (operate / annotate modes) so
// existing apps can be red-lined without taking screenshots first.
// v3: top bar only (no bottom tab), landscape-friendly editor, and the
// mockup-lite project carries captured home / editor screens for feedback.
// v4: components can be placed and dragged over screenshot / URL-embed
// screens to say "put this button here" by layout; move-origin markers with
// arrows express "move this there", and feedback carries a placements
// snapshot (type, text, color, size, % position, arrow ends).
// v5: landscape frames (iPhone横 / iPad横 / Web横) and a portrait <->
// landscape toggle on every screen; components, strokes and pins follow
// by relative position, backgrounds and embeds stay put.
// v6: move EXISTING controls as an implementation instruction. On a URL
// embed whose app implements the bridge protocol v1
// (~/workspace/mockup-lite-bridge/PROTOCOL.md), 部品選択 mode lists the
// app's real controls (id / name / role / rect via postMessage), the user
// taps one, then taps where it should go. With no bridge (or on a
// screenshot) the user boxes the control and its destination by hand.
// Either way the feedback row carries a kind:"move" placement (origin %
// -> destination %, component id/name/role, app/screen/URL, comment,
// assignee) that the assignee Muse can code from directly.
// v7: while picking an existing control (部品選択 / hand-boxing) the pencil
// case is hidden and the pen cannot draw or erase anywhere; leaving the
// pick brings it back. The pencil case itself is movable like ShelfBooks':
// drag its grip (finger or pen, no line drawn), toggle 縦/横, position and
// orientation are remembered on this device and clamped inside the canvas.
// 部品選択 can also hand-box the control by dragging whether or not the
// bridge replied (a box over a known component adopts its name/id), and
// origin/destination boxes adjust by corner/edge handles or inside-drag.
// Mockup-style touches: purple selection outline with round corner and
// square edge handles on components and boxes, an オブジェクト panel
// (front/back, align, duplicate, delete, lock; right side, bottom on
// narrow screens), a floating rounded pencil case and a zoom % pill.
// v8 declutters the pick UI (bridge frames are faint, name labels show
// only for the picked / touched component, one short guidance bar at a
// time, no オブジェクト panel while picking an existing control, the
// diagnosis line only when the bridge fails) and adds: snap + alignment
// guides while dragging (the snapped spot's meaning, 右下 / 中央 …, is
// saved on the feedback placement), multi-select + grouping (lasso or
// tap-toggle; a group move saves as one instruction), a saved-parts
// library (named, tagged with its target app, reusable on any screen),
// lasso selection with strokes as movable/deletable objects, and
// copy/paste of components, boxes and groups across frames (relative
// position/size, so portrait <-> landscape and phone <-> iPad work).
// v9 shrinks the pick guidance from a bottom sheet covering the canvas to
// a one-line pill in the top-left corner (below the mode toggle on URL
// embeds), makes the オブジェクト panel icon-centred and collapsible to a
// small pill, and re-asserts the pencil-case rule for every screen kind:
// while 部品選択 / hand-boxing / lasso is active the pencil case is hidden
// and the pen draws/erases nothing (screenshot screens included).
// v10 makes moving feel like dragging: grab an existing control (bridge),
// a boxed origin, a placed component, a box or a whole group/selection
// and pull — a named ghost follows the finger/pen over a faint trace of
// the origin, and releasing drops it there (tap-to-pick / tap-destination
// still work). Smooth-drag rules (the usual GitHub drag-library shape):
// Pointer Events + setPointerCapture, touch-action/user-select none, a
// few-px activation distance so taps stay taps, pointermove coalesced
// into one requestAnimationFrame, the ghost moved by writing
// transform: translate3d directly to its DOM node (no React state, no
// layout reads, no autosave per move), snap guides drawn the same way,
// and the position committed to state/history exactly once on
// pointerup. pointercancel reverts to the pre-drag position.
// v11 shrinks the pencil case (it was too big, with too many colours):
// it folds down to a small pen-icon pill (tap to reopen; the pill itself
// drags to move), the open case is one tight row, colours are black and
// red only, no highlighter or lasso button, and widths are three. Folded state, position and orientation
// are remembered on the device.
// v12 fixes the bridge against opaque origins: the embed iframe carries
// sandbox="allow-same-origin allow-scripts allow-forms allow-modals" (no
// allow-top-navigation) so the embedded app keeps its own origin and
// storage instead of becoming opaque ("null"), which made child apps
// reject the component request and fail to save. Replies are matched by
// event.source === the iframe's contentWindow plus type/protocol, never
// by event.origin string alone (origin "null" is accepted), the listener
// is registered in a layout effect before embeds load, the request goes
// to the embed origin first and retries to "*" (it carries no user data;
// duplicate replies are dropped by requestId), and the failure diagnosis
// shows the last event.origin actually seen.
// v13 fixes grab-and-drag of existing controls on the real device (the
// user reported 既存ボタンをつかんで動かせない): the bridge hit test now
// has finger-sized padding around a control (a near-miss used to start
// hand-boxing instead of the drag), box handle tolerance is capped by
// the box's own size so grabbing the middle of a small origin box
// carries it instead of resizing it (the old 30px tolerance covered
// most of a button-sized box), every gesture is bound to its pointerId
// (a second finger's move/up no longer moves or ends the drag; a second
// touch during a one-finger drag takes over as pinch), touch pointers
// are tracked from pointerdown in every mode, and a window-level
// pointerup/pointercancel cleanup unsticks pen/pointer state when the
// release lands outside the canvas (capture lost). touch-action:none
// also sits on the frame and the embed overlay themselves, not only on
// the canvas ancestor. Tap-pick, snap/guides, the ghost, and the saved
// feedback shape are unchanged.
// v14 adds the top five from the GitHub survey
// (~/workspace/research/mockup-github-features-2026-12-24/report.md):
// (1) 見た目の試し変更 — a picked existing control gets a small adjust
// row (幅/高さ/文字/余白/色/背景) previewed on the named frame/ghost
// (the embed's CSS cannot be touched from the parent); the bridge may
// report style {fontSize,padding,color,backgroundColor} as current
// values and the feedback carries styleDiff "font-size: 14px → 16px"
// (from null = 現在値不明, desired value only, never guessed).
// (2) 移動先の距離 — destination/placed rects carry px distances to
// each frame edge and to the nearest neighbour on each side.
// (3) 実装後の照合 — a feedback row's move/style placements can be
// overlaid on the same screen after re-fetching the component list:
// 指示先 vs 今の位置, 合っている/ずれている/見つからない (done rows too).
// (4) 特定情報 — bridge-reported selector / componentName / sourceFile
// ride along on the row (shown from v28; see the v28 note).
// (5) 指示束 — move/style/placed/pin instructions on one screen bundle
// into one numbered feedback row with on-canvas number markers.
// All placement additions are optional/defaulted: old rows keep parsing.
// Also in v14: the pen tools (ペン/消しゴム/黒・赤/太さ/元に戻す・
// やり直す) move into the one-row top bar and the floating pencil case
// (folded pill included) is gone; colour/width fold behind a toggle on
// phone widths, and the whole pen group dims/disables while picking.
// Red-lining stays Apple Pencil only; fingers pan / turn pages.
// v15 shrinks the pick guidance after the user's 「邪魔」 screenshot: the
// guidance is a small pill under the top bar (component name + next step
// on one line, the actions as tiny buttons under it) and never a wide
// panel over the frame. The 見た目 adjust row starts folded — it opens
// only from its 見た目 button and closes again — and the bridge-failure
// diagnosis folds behind a 診断 toggle the same way. Style trial /
// distances / verification / identification / bundles / drag / top-bar
// pen are unchanged; no schema or feedback-format change.
// v16 adds the AI Studio (Gemini Helium Extra High) top five, all as
// optional/defaulted placement fields (old rows keep parsing, AI-facing
// detail stays off the editing canvas): (1) layout context + DOM
// destination anchor — the bridge may report layout (parent
// display/flex/justify/align/gap/position, prev/next sibling); the
// destination's structural spot (before/after which control, alignment)
// is inferred from known rects and saved with the origin-gap choice
// (詰める/空けたまま), so moves are not implemented as absolute px.
// (2) AI投入パッケージ + apply scope — save time records the real URL,
// frame size, scroll position (when reported) and screen name; each
// instruction carries scopeWidth (全幅/この幅のみ) and scopeTarget
// (この1部品/同種すべて); the bundle bar's one AI用に出力 entry copies /
// saves a numbered composite image (red-lines + selection frames + #n)
// with matching structured text. (3) className / cssVars /
// selectorCount ride along when the bridge reports them, and desired
// style values carry 生px厳守 vs 既存トークンに丸めてOK. (4) 照合 now
// compares target vs measured within ±2px (position, size, desired
// style), extracts only the drift as a copyable 修正パッチ that can also
// be saved as feedback; overlay is thin green when matching, red with
// numeric tags when off. (5) keep-condition chips + a one-line intent
// per instruction, and テキスト変更 / 非表示 / 削除 as instruction
// kinds. Non-default choices show as a small label in the pill; pills
// fade while dragging/drawing. Top bar stays one row, no bottom tab.
// v17 details the bridge-failure diagnosis (English app embed kept
// showing 応答なし / ready未受信 with no event.origin at all): every
// message event is counted BEFORE the type/protocol/source matching,
// and the folded 診断 text now also shows the raw count plus the last
// raw message's event.origin, data.type (when a string), whether
// event.source matched the target iframe's contentWindow, and the
// short discard reason (source不一致 / type不一致 / protocol不一致)
// when it was dropped. Matching itself is unchanged (source + type/
// protocol, origin "null" accepted); the raw record lives in a ref so
// unrelated messages never re-render the editor while 診断 is closed,
// and mirrors into state only while 診断 is open.
// v18 folds the guidance panel away and lightens dragging (the user's
// 「折り畳めるようにして。後もっとドラッグ軽くして」 screenshot: the
// done-stage panel covered the frame's top-left). The move / bridge-pick
// guidance folds to a small pill from its 畳む button (tap the pill to
// reopen; the choice is remembered on this device) and auto-folds while
// any drag is active, restoring on release. Dragging gets lighter: snap
// candidates are built once per drag into a sorted index (binary search
// per move, no per-move candidate arrays / bridge-rect mapping — the
// mapped bridge rects are cached by bridge-info identity too), snap
// guides move by translate3d instead of left/top, coalesced pointer
// points keep only the latest for drags (drawing still takes them all),
// a transparent cover sits over the canvas (and iframes get
// pointer-events:none) while a drag is active so an embed cannot steal
// the pointer, and shadows / filters / backdrop blur are switched off
// canvas-wide for the drag's duration (the ghost's drop-shadow filter
// is gone outright). Ghost transform writes, rAF coalescing, pointer
// capture, touch-action:none, the activation threshold and
// pointercancel-revert are unchanged, as are the feedback format, the
// bridge matching and the diagnosis text.
// v19 ties everything to the embedded app's CURRENT screen (the bridge
// reply's app.screen), so operating the embed to another screen no
// longer leaves the previous screen's controls / pins / red lines
// looking like they belong to the new one: entering 部品選択 (and a
// bridge ready announce, i.e. a fresh document) discards the old
// component list and re-requests it (v24 removed the operate/annotate
// periodic re-request; see the v24 note), and the current
// screen name shows in the mode toggle, the frame header and the pick
// guidance. A pin captures the screen name + scroll position at tap
// time and saves them on its placement (kind:"pin", also outside a
// bundle) and in the row's screenName, so the feedback list says which
// screen and where. A red-line stroke captures the screen name it was
// drawn on (optional stroke.appScreen in the document; pre-v19 strokes
// have none and always show): strokes for another screen hide and come
// back when the app returns to their screen, and hidden strokes are
// not erasable/selectable meanwhile. Apps that report no screen name
// keep the old frame-attached behaviour. No schema migration: pin data
// rides the existing placements JSON, the stroke field is optional.
// v20: the editor opens in 操作 (operate) mode, every time — the mode
// is not remembered or restored, and adding an embed screen / applying
// a URL / finishing a 部品選択 save no longer lands in 赤入れ either.
// 赤入れ starts only when the user picks it (top toggle, or a deliberate
// red-line action like the pen, pin placement or placing a part).
// v21: the mode toggle is 操作 / 部品選択 only — 赤入れ leaves the toggle
// and is entered from the pencil (pen) button in the top bar instead.
// Pressing the pencil again, or 操作 / 部品選択, leaves writing mode.
// Default stays 操作 (v20); one-row top bar unchanged.
// v22: 場所を見る — a feedback row's 場所を見る (in the editor's feedback
// sheet and on the home feedback list, which opens the project first)
// shows where the request was written: the screen frame is centred, and
// for a URL embed whose placements carry an app screen name the embed is
// asked to go there via the bridge's one navigation request
// {type:"mockup-lite:navigate", protocol:1, requestId, screen, scrollX,
// scrollY} (sent after the embed's ready/load, retried to "*" like the
// component request; the app answers {type:"mockup-lite:navigated",
// protocol:1, requestId, ok, screen}). Only after an ok answer do the
// marks appear — pin point, a move's origin and destination frames — so
// marks never sit on the wrong screen; no answer says このアプリはまだ
// 場所へ飛べない and shows no marks. Feedback with no saved screen name
// (pre-v19) shows marks only, with a short note saying so. The status
// pill is small and closable. This is the bridge's only command into an
// app (screen + scroll restore, development-only like the rest).
// v23: screen + STATE. A bridge reply may carry state {overlay, tab,
// expanded, innerScroll} — the small screen a button opened (modal /
// panel), the selected tab, open panels and inner scroll positions, by
// app-defined names only (no user data). The current-place display is
// 画面名／状態 (ホーム／設定が開いている); picks, pins and red lines
// record screen + state together, and red lines / pin markers show
// only in the same state (innerScroll is recorded/restored, not part
// of the identity — scrolling a panel a little must not hide lines).
// Feedback placements carry appState (null = the app reported none, or
// a pre-v23 row: old behaviour). 場所を見る sends state in the navigate
// request; if the answer's screen matches but its state does not (or
// the app answers ok:false on the right screen), marks still show with
// a short 状態まで戻せなかった note instead of pretending.
// v24: lightness pass (user: 「むちゃくちゃ重くなった」). No periodic
// screen/state confirmation while operating — the v19 2.5s poll is
// gone; confirmation happens on mode switch, entering 部品選択, a
// ready announce, an unsolicited resend from the app, and once when
// the active frame changes to a known bridge app. Drags do no snap /
// distance / structure work per move (transform only); snap runs once
// on release, distances/structure still at save. Bridge component
// frames render only for picked members and the touched/hovered
// control (the hover frame is a direct-DOM element, no state, so
// hovering re-renders nothing). Pen drawing writes the draft line's
// points straight to the DOM instead of setState per frame, and the
// eraser rejects strokes by cached bounding box before scanning
// points. Autosave stays debounced (700ms after edits stop).
// Features, feedback format and stored data are unchanged.
// v25: no feature change. The mockup-lite project gains a GitHub版
// URL-embed screen (the GitHub Pages build of mockup-lite itself) via
// the one-time applyV25GithubEmbed post-submit action, so its own UI
// can be 部品選択 / red-lined; the screenshot screens stay, and
// deleting the embed never brings it back (app_meta marker).
// v26: no feature change in the Space. The GitHub版 is rebuilt from
// this same frontend code (App.tsx / bridge.ts / theme.css copied
// verbatim to ~/workspace/mockup-lite-github/, only the server-action
// client swapped for a localStorage one with the same shapes, data
// starting empty), replacing the earlier look-alike static replica,
// so 部品選択 / drag / 赤入れ on the embed act on the real UI code.
// v27: fixed-position dialogs/sheets (delete confirms, settings, AI
// package, feedback sheet, prototype footer) now pad their bottom by
// the host bottom bar (--bottom-padding) / safe area, so their buttons
// are not hidden under the Muse app's bottom bar on phones (the
// editor canvas already subtracted it; fixed overlays escaped it).
// The GitHub版 embed URL gains ?v=27 via the one-time
// applyV27GithubEmbedRefresh action so a stale cached v1 embed reloads.
// v28: the 英語アプリ project gains a 北大英語（試用） URL-embed screen
// (https://english-react-grab-trial.pages.dev, React Grab trial) via
// the one-time applyV28EnglishTrialEmbed action; the production embed
// and appUrl stay as they are. When a picked control's bridge reply
// carries componentName / sourceFile / sourcePath / sourceLine /
// sourceColumn, the pick guidance shows the component name and source
// location, and they ride along on the feedback placement
// (codeComponentName / sourceFile / sourcePath / sourceLine /
// sourceColumn), in the feedback-list summary and in the AI package's
// 特定情報. Bridges reporting none of it (production) behave exactly
// as before; old feedback rows parse with ""/null defaults. Dragging
// is unchanged.

type CompType =
  | "button"
  | "iconbutton"
  | "tab"
  | "input"
  | "heading"
  | "body"
  | "list"
  | "tabbar"
  | "card"
  | "image"
  | "origin";
type ScreenKind = "iphone" | "ipad" | "web";
type Orientation = "portrait" | "landscape";
type Tool = "pen" | "highlighter" | "eraser" | "lasso";

interface Comp {
  id: string;
  type: CompType;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  targetScreenId: string | null;
  color?: string;
  // Origin markers only: destination component the move arrow points to.
  linkedCompId?: string | null;
  // Locked in the オブジェクト panel: cannot be moved or resized.
  locked?: boolean;
  // v8 group membership (multi-select / lasso grouping).
  groupId?: string;
  groupLabel?: string;
  // v8 library stamp: placed from a saved part (name + target app), and
  // for bridge picks the real component id / role it came from.
  libraryName?: string;
  libraryApp?: string;
  sourceComponentId?: string;
  sourceRole?: string;
}
// v23: embedded-app state beyond the screen name (see header). Names
// are app-defined (設定, 履歴タブ …); null = not reported / unknown,
// an all-empty state = reported, nothing open.
interface AppState {
  overlay: string;
  tab: string;
  expanded: string[];
  innerScroll: { id: string; x: number; y: number }[];
}
// Sanitise a bridge-reported state (untrusted input): strings capped,
// arrays capped, numbers finite. Non-object = not reported (null).
function parseAppState(raw: unknown): AppState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const expanded = Array.isArray(r.expanded)
    ? [...new Set(r.expanded.map(name).filter(Boolean))].slice(0, 50)
    : [];
  const innerScroll = Array.isArray(r.innerScroll)
    ? r.innerScroll
        .filter(
          (v): v is { id: string; x: number; y: number } =>
            !!v && typeof v === "object" &&
            typeof (v as { id?: unknown }).id === "string" &&
            typeof (v as { x?: unknown }).x === "number" &&
            Number.isFinite((v as { x: number }).x) &&
            typeof (v as { y?: unknown }).y === "number" &&
            Number.isFinite((v as { y: number }).y),
        )
        .slice(0, 50)
        .map((v) => ({ id: v.id.slice(0, 200), x: Math.round(v.x), y: Math.round(v.y) }))
    : [];
  return { overlay: name(r.overlay), tab: name(r.tab), expanded, innerScroll };
}
// Human label of a state: 設定が開いている / 履歴タブ / … ("" = nothing).
function stateLabel(state: AppState | null | undefined): string {
  if (!state) return "";
  const parts: string[] = [];
  if (state.overlay) parts.push(`${state.overlay}が開いている`);
  if (state.tab) parts.push(`${state.tab}タブ`);
  for (const n of state.expanded) {
    if (n !== state.overlay) parts.push(`${n}が開いている`);
  }
  return parts.join("・");
}
// 画面名＋状態 for display: ホーム／設定が開いている.
function screenStateLabel(appScreen: string, state: AppState | null | undefined): string {
  const label = stateLabel(state);
  return appScreen ? (label ? `${appScreen}／${label}` : appScreen) : label;
}
// Structural identity (overlay / tab / expanded); innerScroll is a
// position to restore, not part of which place this is.
function sameAppState(a: AppState | null | undefined, b: AppState | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.overlay !== b.overlay || a.tab !== b.tab) return false;
  const ea = [...a.expanded].sort();
  const eb = [...b.expanded].sort();
  return ea.length === eb.length && ea.every((v, i) => v === eb[i]);
}
// Whether restoring this state needs the app to do anything at all.
function appStateNeedsRestore(state: AppState | null | undefined): boolean {
  if (!state) return false;
  return (
    !!state.overlay || !!state.tab || state.expanded.length > 0 ||
    state.innerScroll.some((v) => v.x !== 0 || v.y !== 0)
  );
}
interface Stroke {
  id: string;
  tool: "pen" | "highlighter";
  color: string;
  width: number;
  points: { x: number; y: number }[];
  // v8: a stroke grouped with components moves with the group.
  groupId?: string;
  // v19: embedded-app screen (bridge app.screen) this line was drawn
  // on. Absent on pre-v19 strokes and on screens with no reported
  // screen name: those stay attached to the frame and always show.
  appScreen?: string;
  // v23: state (open modal / tab / panels) the line was drawn in.
  // Absent/null = not recorded (pre-v23, or app reports no state):
  // shown in every state of that screen, as before.
  appState?: AppState | null;
}
type BgKind = "none" | "screenshot" | "url";
interface Screen {
  id: string;
  name: string;
  kind: ScreenKind;
  // Absent on pre-v5 documents: iphone/ipad portrait, web landscape.
  orientation?: Orientation;
  x: number;
  y: number;
  bgKey: string | null;
  // Optional for v1 documents; derive from bgKey when absent.
  bgKind?: BgKind;
  embedUrl: string | null;
  components: Comp[];
  strokes: Stroke[];
}

function bgKindOf(screen: Screen): BgKind {
  if (screen.bgKind) return screen.bgKind;
  return screen.bgKey ? "screenshot" : "none";
}

// Accept "example.com/page" as well as full URLs; only http(s) embeds.
function normalizeEmbedUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}
// v28: 埋め込み先プリセット。本番URLの置き換えではなく、試用URLを
// 新しい画面として追加する入口。データはバックアップ読み込み前提で、
// ログインはさせない（eng側の試用ビルド運用）。
const EMBED_PRESETS = [
  { name: "北大英語（試用）", url: "https://english-react-grab-trial.pages.dev" },
] as const;
type Assignee = "main" | "dev" | "eng";
type FeedbackStatus = "open" | "relayed" | "in_progress" | "done";
const ASSIGNEE_LABEL: Record<Assignee, string> = {
  main: "main",
  dev: "dev（数学）",
  eng: "eng（英語）",
};
const STATUS_LABEL: Record<FeedbackStatus, string> = {
  open: "未対応",
  relayed: "伝達済み",
  in_progress: "対応中",
  done: "対応済み",
};
interface Doc {
  version: 1;
  screens: Screen[];
}
type Feedback = ApiResponse<typeof api, "listFeedback">["feedback"][number];

const FRAME: Record<
  ScreenKind,
  { label: string; portrait: { w: number; h: number }; landscape: { w: number; h: number } }
> = {
  iphone: { label: "iPhone", portrait: { w: 360, h: 780 }, landscape: { w: 780, h: 360 } },
  ipad: { label: "iPad", portrait: { w: 660, h: 880 }, landscape: { w: 880, h: 660 } },
  web: { label: "Web", portrait: { w: 600, h: 900 }, landscape: { w: 900, h: 600 } },
};

function defaultOrientation(kind: ScreenKind): Orientation {
  return kind === "web" ? "landscape" : "portrait";
}
function orientationOf(screen: Screen): Orientation {
  return screen.orientation ?? defaultOrientation(screen.kind);
}
function frameOf(screen: Screen): { w: number; h: number; label: string } {
  const o = orientationOf(screen);
  const size = FRAME[screen.kind][o];
  return { ...size, label: `${FRAME[screen.kind].label}${o === "landscape" ? "横" : "縦"}` };
}
// Where a feedback pin sits in the screen's current frame: pins keep their
// relative position across portrait <-> landscape toggles. Pre-v5 pins have
// no stored frame size; their frames were always the default orientation.
function pinPosIn(screen: Screen, fb: { pinX: number | null; pinY: number | null; pinFrameW: number | null; pinFrameH: number | null }) {
  const f = frameOf(screen);
  const base = FRAME[screen.kind][defaultOrientation(screen.kind)];
  const fromW = fb.pinFrameW ?? base.w;
  const fromH = fb.pinFrameH ?? base.h;
  return {
    x: ((fb.pinX ?? fromW / 2) / fromW) * f.w,
    y: ((fb.pinY ?? fromH / 2) / fromH) * f.h,
  };
}

const COMP_DEFS: { type: CompType; label: string; text: string; w: number; h: number }[] = [
  { type: "button", label: "ボタン", text: "ボタン", w: 200, h: 52 },
  { type: "iconbutton", label: "アイコンボタン", text: "＋", w: 56, h: 56 },
  { type: "tab", label: "タブ", text: "タブ", w: 128, h: 52 },
  { type: "input", label: "入力欄", text: "入力してください", w: 280, h: 52 },
  { type: "heading", label: "見出し", text: "見出し", w: 280, h: 48 },
  { type: "body", label: "本文", text: "本文のテキストです。ここに説明を書きます。", w: 280, h: 84 },
  { type: "list", label: "リスト行", text: "リストの項目", w: 320, h: 60 },
  { type: "tabbar", label: "タブバー", text: "ホーム / 検索 / 設定", w: 360, h: 64 },
  { type: "card", label: "カード", text: "カードの内容", w: 300, h: 160 },
  { type: "image", label: "画像枠", text: "画像", w: 280, h: 200 },
  { type: "origin", label: "移動元の印", text: "今ここ", w: 160, h: 56 },
];

const COMP_COLORS: { name: string; value: string }[] = [
  { name: "青", value: "#2563eb" },
  { name: "赤", value: "#e11d48" },
  { name: "緑", value: "#16a34a" },
  { name: "橙", value: "#ea580c" },
  { name: "紫", value: "#7c3aed" },
  { name: "黒", value: "#111827" },
  { name: "グレー", value: "#64748b" },
  { name: "白", value: "#ffffff" },
];

// v11: red-pen colours only — black and red, no palette.
const COLORS: { name: string; value: string }[] = [
  { name: "黒", value: "#111827" },
  { name: "赤", value: "#dc2626" },
];
const WIDTHS = [2, 5, 10];
const WIDTH_LABELS = ["細", "中", "太"];

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function compLabel(comp: Comp): string {
  const def = COMP_DEFS.find((d) => d.type === comp.type);
  const first = comp.text.split("\n")[0]?.trim() ?? "";
  return `${def?.label ?? comp.type}${first ? `「${first.slice(0, 30)}」` : ""}`;
}

// The meaning of a spot inside the frame, for feedback placements:
// 右下 / 中央 / 左上 / 下中央 … Empty when the rect sits nowhere notable.
function positionLabel(rect: Rect, f: { w: number; h: number }): string {
  const near = (v: number, total: number) => Math.abs(v) <= Math.max(10, total * 0.03);
  const horiz = near(rect.x, f.w)
    ? "左"
    : near(rect.x + rect.w - f.w, f.w)
      ? "右"
      : near(rect.x + rect.w / 2 - f.w / 2, f.w)
        ? "中央"
        : "";
  const vert = near(rect.y, f.h)
    ? "上"
    : near(rect.y + rect.h - f.h, f.h)
      ? "下"
      : near(rect.y + rect.h / 2 - f.h / 2, f.h)
        ? "中央"
        : "";
  if (horiz === "中央" && vert === "中央") return "中央";
  if (!horiz && !vert) return "";
  if (!horiz) return `${vert}寄り`;
  if (!vert) return `${horiz}寄り`;
  return horiz === "中央" ? `${vert}中央` : `${horiz}${vert}`;
}

// ---- v14: style trial / distances / verification helpers ----

// Current style values a bridge may optionally report for a control.
// fontSize/padding arrive as px numbers or strings; colours as CSS
// strings. Absent = unknown; the UI never guesses a current value.
interface BridgeStyle {
  fontSize?: string;
  padding?: string;
  color?: string;
  backgroundColor?: string;
}
// Desired style being tried on a picked control (small adjust row).
interface StyleDraft {
  w: number;
  h: number;
  fontSize: string;
  padding: string;
  color: string;
  backgroundColor: string;
}
interface StyleDiffEntry {
  property: string;
  from: string | null;
  to: string;
}
interface NeighborRect {
  id: string;
  name: string;
  rect: Rect;
}
interface RectDistances {
  left: number;
  right: number;
  top: number;
  bottom: number;
  neighbors: { componentId: string; componentName: string; side: string; distance: number }[];
}

// ---- v16: layout context / destination anchor / instruction options ----

// Layout context a bridge may optionally report for a control: how its
// parent lays it out and which controls sit immediately beside it.
interface BridgeLayout {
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
}
// Inferred structural spot at a destination rect.
interface DestAnchor {
  beforeId: string;
  beforeName: string;
  afterId: string;
  afterName: string;
  align: string;
  summary: string;
}
type InstrAction = "move" | "text" | "hide" | "delete";
interface InstrOptions {
  keepConditions: string[];
  intent: string;
  scopeWidth: "all" | "this";
  scopeTarget: "one" | "all-similar";
  originGap: "collapse" | "keep";
  stylePrecision: "exact" | "token";
  actionType: InstrAction;
  newText: string;
}
const KEEP_CONDITIONS = [
  "文字サイズ維持",
  "折り返し禁止",
  "既存色維持",
  "他部品の位置維持",
  "スクロール領域を変えない",
];
function defaultInstr(): InstrOptions {
  return {
    keepConditions: [],
    intent: "",
    scopeWidth: "all",
    scopeTarget: "one",
    originGap: "collapse",
    stylePrecision: "token",
    actionType: "move",
    newText: "",
  };
}
// Small pill label, shown only when a choice differs from the standard.
function nonDefaultInstrLabel(o: InstrOptions): string {
  const bits: string[] = [];
  if (o.actionType === "text") bits.push("テキスト変更");
  if (o.actionType === "hide") bits.push("非表示");
  if (o.actionType === "delete") bits.push("削除");
  if (o.scopeWidth === "this") bits.push("この幅のみ");
  if (o.scopeTarget === "all-similar") bits.push("同種すべて");
  if (o.originGap === "keep") bits.push("空きはそのまま");
  if (o.stylePrecision === "exact") bits.push("生px厳守");
  if (o.keepConditions.length) bits.push(`維持${o.keepConditions.length}`);
  if (o.intent.trim()) bits.push("意図あり");
  return bits.join("・");
}

// Infer where a destination rect sits structurally among known controls:
// the nearest neighbour on the tighter axis names the anchor (「保存」の
// 右隣 / 「検索」の下 …), alignment comes from the frame position. This
// is an inference from rects, and the summary says so (推定).
function inferDestAnchor(
  dest: Rect,
  f: { w: number; h: number },
  neighbors: NeighborRect[],
  excludeIds: Set<string>,
): DestAnchor | null {
  const cands = neighbors.filter((n) => !excludeIds.has(n.id) && n.name);
  let best: { gap: number; anchor: DestAnchor } | null = null;
  const consider = (gap: number, anchor: DestAnchor) => {
    if (gap < -4) return;
    if (!best || gap < best.gap) best = { gap, anchor };
  };
  for (const n of cands) {
    const r = n.rect;
    const overlapY = Math.min(dest.y + dest.h, r.y + r.h) - Math.max(dest.y, r.y);
    const overlapX = Math.min(dest.x + dest.w, r.x + r.w) - Math.max(dest.x, r.x);
    if (overlapY > Math.min(dest.h, r.h) * 0.4) {
      consider(dest.x - (r.x + r.w), {
        beforeId: "", beforeName: "", afterId: n.id, afterName: n.name,
        align: "", summary: `「${n.name}」の右隣（推定）`,
      });
      consider(r.x - (dest.x + dest.w), {
        beforeId: n.id, beforeName: n.name, afterId: "", afterName: "",
        align: "", summary: `「${n.name}」の左隣（推定）`,
      });
    }
    if (overlapX > Math.min(dest.w, r.w) * 0.4) {
      consider(dest.y - (r.y + r.h), {
        beforeId: "", beforeName: "", afterId: n.id, afterName: n.name,
        align: "", summary: `「${n.name}」の下（推定）`,
      });
      consider(r.y - (dest.y + dest.h), {
        beforeId: n.id, beforeName: n.name, afterId: "", afterName: "",
        align: "", summary: `「${n.name}」の上（推定）`,
      });
    }
  }
  const spot = positionLabel(dest, f);
  const align = spot.includes("左") ? "左揃え" : spot.includes("右") ? "右揃え" : spot.includes("中央") ? "中央揃え" : "";
  if (!best && !align) return null;
  const anchor: DestAnchor = best
    ? (best as { anchor: DestAnchor }).anchor
    : { beforeId: "", beforeName: "", afterId: "", afterName: "", align: "", summary: "" };
  anchor.align = align;
  if (align) anchor.summary = anchor.summary ? `${anchor.summary}・${align}` : `${align}（推定）`;
  return anchor;
}

function layoutSummary(layout: BridgeLayout | null | undefined): string {
  if (!layout) return "";
  const parent = [
    layout.parentDisplay,
    layout.parentFlexDirection && layout.parentFlexDirection !== "row"
      ? layout.parentFlexDirection
      : "",
    layout.parentJustify ? `justify:${layout.parentJustify}` : "",
    layout.parentAlign ? `align:${layout.parentAlign}` : "",
    layout.parentGap && layout.parentGap !== "normal" ? `gap:${layout.parentGap}` : "",
    layout.parentPosition && layout.parentPosition !== "static"
      ? `position:${layout.parentPosition}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sibs = [
    layout.prevSiblingName ? `前「${layout.prevSiblingName}」` : "",
    layout.nextSiblingName ? `次「${layout.nextSiblingName}」` : "",
  ]
    .filter(Boolean)
    .join("・");
  return [parent ? `親 ${parent}` : "", sibs].filter(Boolean).join("／");
}

// px distance from a rect to each frame edge, plus the nearest
// neighbouring control on each side (gap between the rects, only when
// they overlap on the other axis so the number reads as a margin).
function distancesFor(rect: Rect, f: { w: number; h: number }, neighbors: NeighborRect[]): RectDistances {
  const best = new Map<string, { componentId: string; componentName: string; side: string; distance: number }>();
  const consider = (side: string, gap: number, n: NeighborRect) => {
    if (gap < 0) return;
    const cur = best.get(side);
    if (!cur || gap < cur.distance) {
      best.set(side, {
        componentId: n.id,
        componentName: n.name,
        side,
        distance: Math.round(gap),
      });
    }
  };
  for (const n of neighbors) {
    const r = n.rect;
    const overlapY = Math.min(rect.y + rect.h, r.y + r.h) - Math.max(rect.y, r.y) > 0;
    const overlapX = Math.min(rect.x + rect.w, r.x + r.w) - Math.max(rect.x, r.x) > 0;
    if (overlapY) {
      consider("左", rect.x - (r.x + r.w), n);
      consider("右", r.x - (rect.x + rect.w), n);
    }
    if (overlapX) {
      consider("上", rect.y - (r.y + r.h), n);
      consider("下", r.y - (rect.y + rect.h), n);
    }
  }
  return {
    left: Math.round(rect.x),
    right: Math.round(f.w - (rect.x + rect.w)),
    top: Math.round(rect.y),
    bottom: Math.round(f.h - (rect.y + rect.h)),
    neighbors: ["左", "右", "上", "下"]
      .map((side) => best.get(side))
      .filter((n): n is NonNullable<typeof n> => !!n),
  };
}

function distancesSummary(d: RectDistances | null | undefined): string {
  if (!d) return "";
  const edges = `左端から${d.left}px・右端から${d.right}px・上端から${d.top}px・下端から${d.bottom}px`;
  const near = d.neighbors
    .map((n) => `${n.side}の「${n.componentName}」まで${n.distance}px`)
    .join("・");
  return near ? `${edges}／${near}` : edges;
}

function parsePx(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

// Diff between the picked control's current look and the trial look.
// Width/height current values are the origin rect; font-size/padding/
// colours come from the bridge-reported style when present (from null
// when not reported — the desired value alone is recorded).
function styleDiffFor(
  origin: Rect,
  dest: Rect,
  current: BridgeStyle | undefined,
  draft: StyleDraft | undefined,
): StyleDiffEntry[] {
  const out: StyleDiffEntry[] = [];
  if (Math.round(dest.w) !== Math.round(origin.w)) {
    out.push({ property: "width", from: `${Math.round(origin.w)}px`, to: `${Math.round(dest.w)}px` });
  }
  if (Math.round(dest.h) !== Math.round(origin.h)) {
    out.push({ property: "height", from: `${Math.round(origin.h)}px`, to: `${Math.round(dest.h)}px` });
  }
  if (!draft) return out;
  const push = (property: string, from: string | undefined, to: string) => {
    const t = to.trim();
    if (!t) return;
    if (from !== undefined && from.trim().toLowerCase() === t.toLowerCase()) return;
    out.push({ property, from: from?.trim() ? from.trim() : null, to: t });
  };
  push("font-size", current?.fontSize, draft.fontSize ? `${draft.fontSize}px` : "");
  push("padding", current?.padding, draft.padding ? `${draft.padding}px` : "");
  push("color", current?.color, draft.color);
  push("background-color", current?.backgroundColor, draft.backgroundColor);
  return out;
}

function styleDiffSummary(diff: StyleDiffEntry[] | undefined): string {
  if (!diff || diff.length === 0) return "";
  return diff
    .map((d) => `${d.property}: ${d.from ?? "（現在値不明）"} → ${d.to}`)
    .join("、");
}

// v24: bounding boxes cached per stroke object (length-checked, so
// the in-progress draft line never serves a stale box). The eraser
// and selection boxes used to rescan every point on every move/render.
const strokeRectCache = new WeakMap<Stroke, { len: number; rect: Rect }>();
function strokeRect(stroke: Stroke): Rect {
  const cached = strokeRectCache.get(stroke);
  if (cached && cached.len === stroke.points.length) return cached.rect;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const rect =
    stroke.points.length === 0
      ? { x: 0, y: 0, w: 1, h: 1 }
      : { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  strokeRectCache.set(stroke, { len: stroke.points.length, rect });
  return rect;
}
// v24: polyline points strings cached the same way, so an editor
// re-render does not rebuild every stroke's point list.
const strokePointsCache = new WeakMap<Stroke, { len: number; str: string }>();
function strokePointsStr(stroke: Stroke): string {
  const cached = strokePointsCache.get(stroke);
  if (cached && cached.len === stroke.points.length) return cached.str;
  const str = stroke.points.map((pt) => `${pt.x},${pt.y}`).join(" ");
  strokePointsCache.set(stroke, { len: stroke.points.length, str });
  return str;
}

function unionRect(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}

function pointInPolygon(pt: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (!a || !b) continue;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

// Visual face of one UI component, filling its box. Shared by editor,
// prototype mode and (in simplified form) PNG export.
function ComponentFace({ comp }: { comp: Comp }) {
  const base = "flex h-full w-full items-center overflow-hidden whitespace-pre-wrap break-words";
  const accent = comp.color || "#2563eb";
  switch (comp.type) {
    case "button":
      return (
        <div
          className={`${base} justify-center rounded-xl px-3 text-center text-[17px] font-semibold shadow-[0_2px_10px_rgba(15,23,42,0.25)]`}
          style={{ backgroundColor: accent, color: accent === "#ffffff" ? "#0f172a" : "#ffffff" }}
        >
          {comp.text}
        </div>
      );
    case "iconbutton":
      return (
        <div
          className={`${base} justify-center rounded-full text-center text-[24px] font-semibold shadow-[0_2px_10px_rgba(15,23,42,0.3)]`}
          style={{ backgroundColor: accent, color: accent === "#ffffff" ? "#0f172a" : "#ffffff" }}
        >
          {comp.text}
        </div>
      );
    case "tab":
      return (
        <div
          className={`${base} justify-center border-b-4 bg-white/95 px-3 text-center text-[16px] font-semibold`}
          style={{ borderColor: accent, color: accent }}
        >
          {comp.text}
        </div>
      );
    case "origin":
      return (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border-[3px] border-dashed border-[#e11d48] bg-[#e11d48]/15 px-2 text-center">
          <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
            <line x1="0" y1="0" x2="100" y2="100" stroke="#e11d48" strokeWidth="1.6" strokeOpacity="0.55" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="#e11d48" strokeWidth="1.6" strokeOpacity="0.55" />
          </svg>
          <span className="relative rounded bg-white/85 px-1.5 py-0.5 text-[14px] font-bold text-[#be123c]">
            ✕ {comp.text}
          </span>
        </div>
      );
    case "input":
      return (
        <div className={`${base} rounded-xl border-2 border-[#cbd5e1] bg-white px-3 text-[16px] text-[#94a3b8]`}>
          {comp.text}
        </div>
      );
    case "heading":
      return (
        <div className={`${base} px-1 text-[26px] font-bold leading-tight`} style={{ color: comp.color || "#0f172a" }}>
          {comp.text}
        </div>
      );
    case "body":
      return (
        <div className={`${base} items-start px-1 py-1 text-[16px] leading-relaxed`} style={{ color: comp.color || "#334155" }}>
          {comp.text}
        </div>
      );
    case "list":
      return (
        <div className={`${base} justify-between border-b border-[#e2e8f0] bg-white px-3 text-[17px] text-[#0f172a]`}>
          <span className="min-w-0 flex-1 truncate">{comp.text}</span>
          <span aria-hidden className="pl-2 text-[#94a3b8]">›</span>
        </div>
      );
    case "tabbar": {
      const items = comp.text.split("/").map((s) => s.trim()).filter(Boolean);
      return (
        <div className="flex h-full w-full items-stretch border-t border-[#e2e8f0] bg-[#f8fafc]">
          {(items.length ? items : ["タブ"]).map((item, i) => (
            <div
              key={i}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[13px] ${i === 0 ? "font-semibold" : "text-[#64748b]"}`}
              style={i === 0 ? { color: accent } : undefined}
            >
              <span aria-hidden className={`block h-4 w-4 rounded-full border-2 ${i === 0 ? "" : "border-[#94a3b8]"}`} style={i === 0 ? { borderColor: accent } : undefined} />
              <span className="max-w-full truncate px-1">{item}</span>
            </div>
          ))}
        </div>
      );
    }
    case "card":
      return (
        <div className={`${base} items-start rounded-2xl border border-[#e2e8f0] bg-white p-4 text-[16px] leading-relaxed text-[#0f172a] shadow-[0_2px_10px_rgba(15,23,42,0.08)]`}>
          {comp.text}
        </div>
      );
    case "image":
      return (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-[#94a3b8] bg-[#f1f5f9] text-[15px] text-[#64748b]">
          <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
            <line x1="0" y1="0" x2="100" y2="100" stroke="#cbd5e1" strokeWidth="0.7" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="#cbd5e1" strokeWidth="0.7" />
          </svg>
          <span className="relative rounded bg-[#f1f5f9]/85 px-2 py-0.5">{comp.text}</span>
        </div>
      );
  }
}

// Mockup-style selection handles: purple outline is drawn by the caller;
// corner handles are round, edge-midpoint handles square. hs is frame px
// sized by the caller so handles stay finger/pen-grippable at any zoom.
function SelectionHandles({ rect, hs }: { rect: Rect; hs: number }) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const corners: [number, number][] = [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x + rect.w, rect.y + rect.h],
    [rect.x, rect.y + rect.h],
  ];
  const edges: [number, number][] = [
    [cx, rect.y],
    [rect.x + rect.w, cy],
    [cx, rect.y + rect.h],
    [rect.x, cy],
  ];
  const base = "pointer-events-none absolute z-10 block border-2 border-white bg-[#8b5cf6] shadow";
  return (
    <>
      {corners.map(([x, y], i) => (
        <span
          key={`c${i}`}
          aria-hidden
          className={`${base} rounded-full`}
          style={{ left: x - hs / 2, top: y - hs / 2, width: hs, height: hs }}
        />
      ))}
      {edges.map(([x, y], i) => (
        <span
          key={`e${i}`}
          aria-hidden
          className={`${base} rounded-[3px]`}
          style={{ left: x - hs / 2, top: y - hs / 2, width: hs, height: hs }}
        />
      ))}
    </>
  );
}

// v19: a stroke shows on the embedded app's current screen when it has
// no recorded screen (pre-v19, or the app reports none — frame-attached
// as before), when the current screen is unknown, or when they match.
// v23: same for the state — a line drawn with a modal open shows only
// while that state holds; no recorded state (or none reported now)
// keeps the v19 behaviour.
function strokeOnAppScreen(
  stroke: Stroke,
  appScreen: string,
  appState?: AppState | null,
): boolean {
  if (stroke.appScreen && appScreen && stroke.appScreen !== appScreen) return false;
  if (!stroke.appState || !appState) return true;
  return sameAppState(stroke.appState, appState);
}

function StrokeLayer({
  screen,
  draft,
  fadedIds,
  appScreen = "",
  appState = null,
  draftLineRef,
}: {
  screen: Screen;
  draft?: Stroke | null;
  fadedIds?: Set<string>;
  // v19: the embedded app's current screen; other screens' lines hide.
  appScreen?: string;
  // v23: the embedded app's current state; other states' lines hide.
  appState?: AppState | null;
  // v24: the in-progress line's polyline, written directly during the
  // draw so each pen point does not re-render the editor.
  draftLineRef?: (el: SVGPolylineElement | null) => void;
}) {
  const f = frameOf(screen);
  const visible = screen.strokes.filter((s) => strokeOnAppScreen(s, appScreen, appState));
  const all = draft ? [...visible, draft] : visible;
  return (
    <svg className="pointer-events-none absolute inset-0" width={f.w} height={f.h} viewBox={`0 0 ${f.w} ${f.h}`} aria-hidden>
      {all.map((s) => (
        <polyline
          key={s.id}
          ref={draft && s.id === draft.id ? draftLineRef : undefined}
          points={strokePointsStr(s)}
          fill="none"
          stroke={s.color}
          strokeWidth={s.tool === "highlighter" ? s.width * 3.2 : s.width}
          strokeOpacity={
            (s.tool === "highlighter" ? 0.32 : 1) * (fadedIds?.has(s.id) ? 0.3 : 1)
          }
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

// Dashed red arrows from move-origin markers to their destination component.
function MoveArrowLayer({ screen }: { screen: Screen }) {
  const f = frameOf(screen);
  const arrows = screen.components
    .filter((c) => c.type === "origin" && c.linkedCompId)
    .map((origin) => {
      const dest = screen.components.find((c) => c.id === origin.linkedCompId);
      return dest ? { origin, dest } : null;
    })
    .filter((a): a is { origin: Comp; dest: Comp } => a !== null);
  if (arrows.length === 0) return null;
  return (
    <svg
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: 60 }}
      width={f.w}
      height={f.h}
      viewBox={`0 0 ${f.w} ${f.h}`}
      aria-hidden
    >
      <defs>
        <marker id={`move-arrow-${screen.id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#e11d48" />
        </marker>
      </defs>
      {arrows.map(({ origin, dest }) => {
        const x1 = origin.x + origin.w / 2;
        const y1 = origin.y + origin.h / 2;
        const x2 = dest.x + dest.w / 2;
        const y2 = dest.y + dest.h / 2;
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const shrink = Math.min(28, len / 3);
        return (
          <line
            key={origin.id}
            x1={x1}
            y1={y1}
            x2={x2 - ((x2 - x1) / len) * shrink}
            y2={y2 - ((y2 - y1) / len) * shrink}
            stroke="#e11d48"
            strokeWidth="4"
            strokeDasharray="10 7"
            strokeLinecap="round"
            markerEnd={`url(#move-arrow-${screen.id})`}
          />
        );
      })}
    </svg>
  );
}

// One placement as saved on a feedback row (mirrors placementSchema in
// server/src/actions.ts; v14 fields included).
interface Placement {
  compId: string;
  type: string;
  label: string;
  text: string;
  color: string;
  screenId: string;
  screenName: string;
  screenKind: string;
  orientation: Orientation;
  frameW: number;
  frameH: number;
  x: number;
  y: number;
  w: number;
  h: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  centerXPct: number;
  centerYPct: number;
  linkedCompId: string | null;
  linkedLabel: string;
  toCenterXPct: number | null;
  toCenterYPct: number | null;
  kind: "placed" | "move" | "style" | "pin" | "text" | "hide" | "delete";
  source: "placed" | "bridge" | "boxed" | "pin";
  componentId: string;
  componentName: string;
  role: string;
  appName: string;
  appVersion: string;
  appScreen: string;
  // v23: state the instruction was written in (null = not reported).
  appState: AppState | null;
  appUrl: string;
  toX: number | null;
  toY: number | null;
  toW: number | null;
  toH: number | null;
  toXPct: number | null;
  toYPct: number | null;
  snapLabel: string;
  groupId: string;
  groupLabel: string;
  groupSize: number;
  libraryName: string;
  libraryApp: string;
  selector: string;
  codeComponentName: string;
  sourceFile: string;
  // v28: exact source location ("" / null when not reported).
  sourcePath: string;
  sourceLine: number | null;
  sourceColumn: number | null;
  styleDiff: StyleDiffEntry[];
  distances: RectDistances | null;
  bundleId: string;
  bundleIndex: number;
  bundleSize: number;
  // v16 (see header): layout context, destination anchor, origin gap,
  // extra code identification, style precision, apply scope, save-time
  // scroll/viewport, keep-conditions + intent, replacement text.
  layout: BridgeLayout | null;
  destAnchor: DestAnchor | null;
  originGap: "collapse" | "keep";
  className: string;
  cssVars: { name: string; value: string }[];
  selectorCount: number | null;
  stylePrecision: "exact" | "token";
  scopeWidth: "all" | "this";
  scopeTarget: "one" | "all-similar";
  scrollX: number | null;
  scrollY: number | null;
  viewportW: number;
  viewportH: number;
  keepConditions: string[];
  intent: string;
  newText: string;
}

// v16 fields at their standard values; builders override what they know.
function v16Defaults(info?: BridgeInfo | null) {
  return {
    layout: null as BridgeLayout | null,
    destAnchor: null as DestAnchor | null,
    originGap: "collapse" as const,
    className: "",
    cssVars: [] as { name: string; value: string }[],
    selectorCount: null as number | null,
    stylePrecision: "token" as const,
    scopeWidth: "all" as const,
    scopeTarget: "one" as const,
    scrollX: info?.scrollX ?? null,
    scrollY: info?.scrollY ?? null,
    // v23: only a confirmed-fresh state is recorded, never a stale one.
    appState: info && !info.stale ? info.appState : null,
    viewportW: info?.viewportW ?? 0,
    viewportH: info?.viewportH ?? 0,
    keepConditions: [] as string[],
    intent: "",
    newText: "",
  };
}

// Snapshot of a screen's placed components for a feedback request.
// v14: each placement also carries edge/neighbour distances (neighbours
// are the other placed components plus any bridge controls passed in).
function buildPlacements(screen: Screen, onlyIds?: Set<string>, extraNeighbors: NeighborRect[] = [], info?: BridgeInfo | null): Placement[] {
  const f = frameOf(screen);
  const pct = (v: number, total: number) => Math.round((v / total) * 1000) / 10;
  const groupSizes = new Map<string, number>();
  for (const c of screen.components) {
    if (c.groupId) groupSizes.set(c.groupId, (groupSizes.get(c.groupId) ?? 0) + 1);
  }
  return [...screen.components]
    .filter((c) => !onlyIds || onlyIds.has(c.id))
    .sort((a, b) => a.z - b.z)
    .map((c) => {
      const dest = c.linkedCompId
        ? screen.components.find((d) => d.id === c.linkedCompId)
        : undefined;
      return {
        compId: c.id,
        type: c.type,
        label: compLabel(c),
        text: c.text,
        color: c.color ?? "",
        screenId: screen.id,
        screenName: screen.name,
        screenKind: screen.kind,
        orientation: orientationOf(screen),
        frameW: f.w,
        frameH: f.h,
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        xPct: pct(c.x, f.w),
        yPct: pct(c.y, f.h),
        wPct: pct(c.w, f.w),
        hPct: pct(c.h, f.h),
        centerXPct: pct(c.x + c.w / 2, f.w),
        centerYPct: pct(c.y + c.h / 2, f.h),
        linkedCompId: c.linkedCompId ?? null,
        linkedLabel: dest ? compLabel(dest) : "",
        toCenterXPct: dest ? pct(dest.x + dest.w / 2, f.w) : null,
        toCenterYPct: dest ? pct(dest.y + dest.h / 2, f.h) : null,
        snapLabel: positionLabel(dest ?? c, f),
        groupId: c.groupId ?? "",
        groupLabel: c.groupLabel ?? "",
        groupSize: c.groupId ? (groupSizes.get(c.groupId) ?? 0) : 0,
        libraryName: c.libraryName ?? "",
        libraryApp: c.libraryApp ?? "",
        // v14 unified placement shape (defaults; bundle fields are
        // stamped at bundle-save time).
        kind: "placed" as const,
        source: "placed" as const,
        componentId: c.sourceComponentId ?? "",
        componentName: c.text.split("\n")[0]?.trim() ?? "",
        role: c.sourceRole ?? "",
        // v19: placed over a live embed, the placement names the app
        // screen it was placed on (only when that screen is confirmed
        // fresh, never a stale pre-navigation name).
        appName: info && !info.stale ? info.appName : "",
        appVersion: info && !info.stale ? info.appVersion : "",
        appScreen: info && !info.stale ? info.appScreen : "",
        appUrl:
          info && !info.stale
            ? info.appUrl || (bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : "")
            : "",
        toX: dest ? dest.x : null,
        toY: dest ? dest.y : null,
        toW: dest ? dest.w : null,
        toH: dest ? dest.h : null,
        toXPct: dest ? pct(dest.x, f.w) : null,
        toYPct: dest ? pct(dest.y, f.h) : null,
        selector: "",
        codeComponentName: "",
        sourceFile: "",
        sourcePath: "",
        sourceLine: null,
        sourceColumn: null,
        styleDiff: [] as StyleDiffEntry[],
        distances: distancesFor(dest ?? c, f, [
          ...screen.components
            .filter((n) => n.id !== c.id && n.id !== dest?.id)
            .map((n) => ({ id: n.sourceComponentId ?? n.id, name: compLabel(n), rect: n })),
          ...extraNeighbors,
        ]),
        bundleId: "",
        bundleIndex: 0,
        bundleSize: 0,
        ...v16Defaults(info),
        destAnchor: inferDestAnchor(dest ?? c, f, [
          ...screen.components
            .filter((n) => n.id !== c.id && n.id !== dest?.id)
            .map((n) => ({ id: n.sourceComponentId ?? n.id, name: compLabel(n), rect: n })),
          ...extraNeighbors,
        ], new Set([c.id, c.sourceComponentId ?? "", dest?.id ?? ""])),
      };
    });
}

// v28: "ComponentName · src/path/File.tsx:12:3" from whatever source
// identification a bridge reported ("" when it reported none, so
// production embeds show nothing extra). sourcePath wins over
// sourceFile for the location; line/column append when present.
function sourceInfoLabel(info: {
  componentName?: string;
  sourceFile?: string;
  sourcePath?: string;
  sourceLine?: number | null;
  sourceColumn?: number | null;
}): string {
  const loc = info.sourcePath || info.sourceFile || "";
  const at =
    loc && info.sourceLine !== null && info.sourceLine !== undefined
      ? `${loc}:${info.sourceLine}${
          info.sourceColumn !== null && info.sourceColumn !== undefined
            ? `:${info.sourceColumn}`
            : ""
        }`
      : loc;
  return [info.componentName ?? "", at].filter(Boolean).join(" · ");
}
function placementSourceLabel(
  pl: Placement | Feedback["placements"][number],
): string {
  return sourceInfoLabel({
    componentName: pl.codeComponentName,
    sourceFile: pl.sourceFile,
    sourcePath: pl.sourcePath,
    sourceLine: pl.sourceLine,
    sourceColumn: pl.sourceColumn,
  });
}

// One-line-per-placement summary shown in the feedback list. v14 adds
// bundle numbers, style diffs and edge distances; v28 adds the source
// location (出典 ComponentName · path:line:col) when reported.
function placementSummary(f: Feedback): string {
  if (!f.placements.length) return "";
  const ordered = [...f.placements].sort(
    (a, b) => (a.bundleIndex || 999) - (b.bundleIndex || 999),
  );
  return ordered
    .map((pl) => {
      const num = pl.bundleIndex > 0 ? `${pl.bundleIndex}. ` : "";
      const diff = styleDiffSummary(pl.styleDiff);
      const dist = distancesSummary(pl.distances);
      const scopeBits = [
        pl.destAnchor?.summary ? `置き場所 ${pl.destAnchor.summary}` : "",
        pl.originGap === "keep" ? "元の空きはそのまま" : "",
        pl.scopeWidth === "this" ? "この幅のみ" : "",
        pl.scopeTarget === "all-similar" ? "同種すべて" : "",
        pl.stylePrecision === "exact" && diff ? "生px厳守" : "",
        pl.keepConditions?.length ? `維持: ${pl.keepConditions.join("・")}` : "",
        pl.intent ? `意図: ${pl.intent}` : "",
      ].filter(Boolean);
      const src = placementSourceLabel(pl);
      const extra = [
        src ? `出典 ${src}` : "",
        diff ? `見た目 ${diff}` : "",
        dist ? `距離 ${dist}` : "",
        ...scopeBits,
      ]
        .filter(Boolean)
        .join("／");
      if (pl.kind === "text" || pl.kind === "hide" || pl.kind === "delete") {
        const who = `「${pl.componentName || pl.text}」`;
        const head =
          pl.kind === "text"
            ? `テキスト変更: ${who} → 「${pl.newText}」`
            : pl.kind === "hide"
              ? `非表示: ${who}`
              : `削除: ${who}`;
        return `${num}${head}${extra ? `（${extra}）` : ""}`;
      }
      if (pl.kind === "move" || pl.kind === "style") {
        const who =
          pl.source === "bridge"
            ? `既存部品「${pl.componentName}」${pl.role ? `（${pl.role}` : ""}${pl.componentId ? ` #${pl.componentId}` : ""}${pl.role ? "）" : ""}`
            : `囲んだ部品「${pl.componentName || pl.text}」`;
        const where = [pl.appName, screenStateLabel(pl.appScreen, pl.appState)].filter(Boolean).join(" / ");
        const grp = pl.groupSize > 1 ? `［${pl.groupSize}件をまとめて移動］` : "";
        const snap = pl.snapLabel ? `（${pl.snapLabel}）` : "";
        const head =
          pl.kind === "style"
            ? `見た目指示${where ? `（${where}）` : ""}: ${who}`
            : `移動指示${where ? `（${where}）` : ""}${grp}: ${who} 中心 ${pl.centerXPct}%, ${pl.centerYPct}% → 移動先 中心 ${pl.toCenterXPct}%, ${pl.toCenterYPct}%${snap}`;
        return `${num}${head}${extra ? `（${extra}）` : ""}`;
      }
      if (pl.kind === "pin") {
        // v19: which app screen the pin was placed on, where in the
        // frame, and the scroll position at placement time.
        const where = [
          pl.appScreen
            ? `${pl.appScreen}画面${stateLabel(pl.appState) ? `（${stateLabel(pl.appState)}）` : ""}`
            : "",
          `左上 ${pl.xPct}%, ${pl.yPct}%`,
          pl.snapLabel,
          pl.scrollX !== null && pl.scrollY !== null
            ? `スクロール (${pl.scrollX}, ${pl.scrollY})`
            : "",
        ]
          .filter(Boolean)
          .join("・");
        return `${num}ピン（${where}）${pl.text ? `「${pl.text}」` : ""}${extra ? `（${extra}）` : ""}`;
      }
      const grp = pl.groupSize > 1 ? `［${pl.groupLabel || `${pl.groupSize}件グループ`}］` : "";
      const lib = pl.libraryName ? `［保存部品「${pl.libraryName}」${pl.libraryApp ? `・${pl.libraryApp}` : ""}］` : "";
      const snap = pl.snapLabel ? `・${pl.snapLabel}` : "";
      const base =
        pl.type === "origin" && pl.linkedLabel
          ? `移動: ${pl.label}${grp}（中心 ${pl.centerXPct}%, ${pl.centerYPct}%）→ ${pl.linkedLabel}（中心 ${pl.toCenterXPct}%, ${pl.toCenterYPct}%${snap}）`
          : `${pl.label}${grp}${lib}（左上 ${pl.xPct}%, ${pl.yPct}%・${pl.w}×${pl.h}${pl.color ? `・${pl.color}` : ""}${snap}）`;
      return `${num}${base}${extra ? `（${extra}）` : ""}`;
    })
    .join(" / ");
}

// ---- v6: moving existing controls (bridge protocol v1 + hand boxing)
//
// Bridge: parent -> iframe {type:"mockup-lite:request-components",
// protocol:1, requestId} posted ONLY to the embed URL's origin; iframe ->
// parent {type:"mockup-lite:components", protocol:1, requestId|null,
// app:{name,version,screen,url}, viewport:{width,height},
// components:[{id,name,role,rect:{x,y,width,height}}]} with rect in CSS px.
// v14 optional per-component fields: selector, componentName (code-side
// name), sourceFile, and style {fontSize,padding,color,backgroundColor};
// v28 adds sourcePath / sourceLine / sourceColumn (exact source
// location, e.g. React Grab) — shown in the pick guidance when sent.
// (current values for the style trial). Apps that do not send them keep
// working; absent style values are recorded as 現在値不明.
// from the iframe viewport's top-left, plus a one-time
// {type:"mockup-lite:ready", protocol:1, app:{name,version}}. Replies are
// accepted only from the target iframe's own contentWindow with matching
// type/protocol; unsolicited resends (requestId null, on screen change)
// refresh the list. v22 adds the bridge's only command into an app, for
// 場所を見る: parent -> iframe {type:"mockup-lite:navigate", protocol:1,
// requestId, screen, scrollX, scrollY} asks the app to show that screen
// (restoring scroll when given); it answers {type:"mockup-lite:navigated",
// protocol:1, requestId, ok, screen}. Screen move + scroll only, nothing
// else; development-only like the rest: apps remove it before release
// (see PROTOCOL.md).
interface BridgeComp {
  id: string;
  name: string;
  role: string;
  rect: { x: number; y: number; width: number; height: number };
  // v14 optional identification / current style (see above).
  selector?: string;
  componentName?: string;
  sourceFile?: string;
  sourcePath?: string;
  sourceLine?: number;
  sourceColumn?: number;
  style?: BridgeStyle;
  // v16 optional layout context + extra code identification.
  layout?: BridgeLayout;
  className?: string;
  cssVars?: { name: string; value: string }[];
  selectorCount?: number;
}
interface BridgeInfo {
  status: "idle" | "waiting" | "ready" | "none";
  readySeen: boolean;
  appName: string;
  appVersion: string;
  appScreen: string;
  // v23: state reported with the component list (null = not reported).
  appState: AppState | null;
  appUrl: string;
  viewportW: number;
  viewportH: number;
  // v16: embedded app scroll position when reported (null = unknown).
  scrollX: number | null;
  scrollY: number | null;
  // v19: a fresh component list was requested (mode switch, ready
  // announce, entering 部品選択) and no reply has landed yet, so
  // appScreen / scroll may still describe the screen BEFORE the user
  // operated the embed elsewhere. Display may keep the last name, but
  // pins/strokes/placements only record it once stale clears.
  stale: boolean;
  components: BridgeComp[];
  // v12: event.origin of the last accepted bridge reply (may be "null"
  // for an opaque-origin embed; shown in the failure diagnosis).
  lastEventOrigin: string;
}
// v17: pre-matching record of raw message events for the folded 診断
// text, so "the app never replied" can be told apart from "a reply
// arrived but the parent dropped it". count increments on EVERY
// message event, before type/protocol/source matching; the rest
// describes the last raw message. discardReason is "" when the last
// message passed matching, else one short reason. Session-local only:
// never saved into feedback or the project document.
interface BridgeRawDiag {
  count: number;
  // event.origin of the last raw message (null = none received yet;
  // may be "" or "null" depending on the sender).
  origin: string | null;
  // data.type when it was a string (capped), else null.
  type: string | null;
  // Screen id whose iframe contentWindow matched event.source, else
  // null. The diagnosis compares this with the screen it is shown for.
  sourceScreenId: string | null;
  discardReason: "" | "source不一致" | "type不一致" | "protocol不一致";
}
const emptyBridgeRawDiag: BridgeRawDiag = {
  count: 0,
  origin: null,
  type: null,
  sourceScreenId: null,
  discardReason: "",
};
const emptyBridge: BridgeInfo = {
  status: "idle",
  readySeen: false,
  appName: "",
  appVersion: "",
  appScreen: "",
  appState: null,
  appUrl: "",
  viewportW: 0,
  viewportH: 0,
  scrollX: null,
  scrollY: null,
  stale: false,
  components: [],
  lastEventOrigin: "",
};
// v19: the app screen name only counts as "where the user is now" once
// a reply has confirmed it after the last mode switch / navigation.
function freshAppScreen(info: BridgeInfo | null | undefined): string {
  return info && !info.stale ? info.appScreen : "";
}
// v23: same freshness rule for the state, and the combined label.
function freshAppState(info: BridgeInfo | null | undefined): AppState | null {
  return info && !info.stale ? info.appState : null;
}
function freshScreenStateLabel(info: BridgeInfo | null | undefined): string {
  return info && !info.stale ? screenStateLabel(info.appScreen, info.appState) : "";
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
// A move instruction being composed: pick/box the existing control, then
// pick/box its destination, then save as feedback.
interface MoveDraft {
  screenId: string;
  source: "bridge" | "boxed";
  stage: "pick" | "origin" | "dest" | "done";
  comp: {
    id: string;
    name: string;
    role: string;
    appName: string;
    appVersion: string;
    appScreen: string;
    // v23: state the control was picked in.
    appState?: AppState | null;
    appUrl: string;
    // v14 optional bridge-reported identification / current style.
    selector?: string;
    componentName?: string;
    sourceFile?: string;
    sourcePath?: string;
    sourceLine?: number;
    sourceColumn?: number;
    style?: BridgeStyle;
    // v16 optional layout context + extra code identification.
    layout?: BridgeLayout;
    className?: string;
    cssVars?: { name: string; value: string }[];
    selectorCount?: number;
  } | null;
  // v16 instruction options (keep-conditions, intent, scope, …),
  // edited from the guidance pill's folded 詳細 row.
  instr?: InstrOptions;
  // v14 style trial for a single picked control (adjust row values).
  styleDraft?: StyleDraft;
  origin: Rect | null;
  dest: Rect | null;
  label: string;
  // Started from 部品選択 mode (vs a screenshot's 四角で囲む button):
  // leaving 部品選択 cancels it even after it turns into a hand-boxed draft.
  fromSelect?: boolean;
  lockedOrigin?: boolean;
  lockedDest?: boolean;
  // Which box renders on top (オブジェクト panel 前面/背面 for boxes).
  topBox?: "origin" | "dest";
  // v8 group move: additional existing controls picked/boxed to move
  // together with the first. origin above is the bounding box of all
  // members; dest is that box at the destination, and each member's
  // destination is its origin shifted by the same offset.
  members?: MoveMember[];
  // Picking another member (＋もう1つ) instead of the destination.
  addingMore?: boolean;
  // v23: screen + state when the origin was boxed/picked, so a
  // hand-boxed control with no adopted identity still records where
  // (which modal/tab) it was boxed.
  appScreen?: string;
  appState?: AppState | null;
  groupId?: string;
}
interface MoveMember {
  comp: MoveDraft["comp"];
  origin: Rect;
  label: string;
  source: "bridge" | "boxed";
}

// Bridge rect (iframe viewport CSS px) -> frame px.
function bridgeRectInFrame(screen: Screen, info: BridgeInfo, c: BridgeComp): Rect {
  const f = frameOf(screen);
  const sx = info.viewportW > 0 ? f.w / info.viewportW : 1;
  const sy = info.viewportH > 0 ? f.h / info.viewportH : 1;
  return {
    x: Math.round(c.rect.x * sx),
    y: Math.round(c.rect.y * sy),
    w: Math.max(8, Math.round(c.rect.width * sx)),
    h: Math.max(8, Math.round(c.rect.height * sy)),
  };
}

// Style trial starting point for a picked control: size from its rect,
// font/padding/colours from the bridge-reported current style (blank
// when not reported, so nothing is guessed).
function initialStyleDraft(origin: Rect, comp: MoveDraft["comp"]): StyleDraft {
  const fs = parsePx(comp?.style?.fontSize);
  const pd = parsePx(comp?.style?.padding);
  return {
    w: Math.round(origin.w),
    h: Math.round(origin.h),
    fontSize: fs !== null ? String(Math.round(fs)) : "",
    padding: pd !== null ? String(Math.round(pd)) : "",
    color: comp?.style?.color ?? "",
    backgroundColor: comp?.style?.backgroundColor ?? "",
  };
}

function moveMembers(draft: MoveDraft): MoveMember[] {
  const first: MoveMember[] =
    draft.origin && (draft.comp || draft.label.trim() || draft.stage === "done")
      ? [{ comp: draft.comp, origin: draft.origin, label: draft.label, source: draft.source }]
      : [];
  // When members exist, draft.origin is their bounding box, not a member.
  return draft.members && draft.members.length > 0 ? draft.members : first;
}

function instrOf(draft: MoveDraft): InstrOptions {
  return draft.instr ?? defaultInstr();
}

// Move/style placements for a finished draft. v14: destination size
// (single member) is the dest box size so the style trial's 幅/高さ land
// in toW/toH + styleDiff; distances are computed against bridge
// neighbours (when known) and placed components; selector /
// codeComponentName / sourceFile / sourcePath / sourceLine /
// sourceColumn ride along (v28: also shown in the guidance). styleOnly
// saves kind:"style" with the destination at the origin.
function buildMovePlacements(
  screen: Screen,
  draft: MoveDraft,
  neighbors: NeighborRect[] = [],
  styleOnly = false,
  info?: BridgeInfo | null,
): Placement[] {
  const instr = instrOf(draft);
  // v16 text/hide/delete instructions need no destination.
  const noMove = styleOnly || instr.actionType !== "move";
  if (!draft.origin || (!draft.dest && !noMove)) return [];
  const f = frameOf(screen);
  const pct = (v: number, total: number) => Math.round((v / total) * 1000) / 10;
  const members = moveMembers(draft);
  const groupId = members.length > 1 ? (draft.groupId ?? `move-group-${draft.screenId}`) : "";
  const groupLabel = members.length > 1 ? `${members.length}つの部品をまとめて移動` : "";
  const destBox = noMove
    ? {
        x: draft.origin.x,
        y: draft.origin.y,
        w: draft.styleDraft?.w ?? draft.origin.w,
        h: draft.styleDraft?.h ?? draft.origin.h,
      }
    : (draft.dest as Rect);
  const dx = destBox.x - draft.origin.x;
  const dy = destBox.y - draft.origin.y;
  const memberIds = new Set(members.map((m) => m.comp?.id).filter(Boolean));
  return members.map((member) => {
    const o = member.origin;
    const d =
      members.length === 1
        ? { x: o.x + dx, y: o.y + dy, w: destBox.w, h: destBox.h }
        : { x: o.x + dx, y: o.y + dy, w: o.w, h: o.h };
    const comp = member.comp;
    const name = comp?.name || member.label.trim();
    return {
      compId: comp?.id ?? "",
      type: (comp?.role || "origin").slice(0, 32),
      label: comp
        ? `既存部品「${name}」${comp.role ? `（${comp.role}）` : ""}`
        : `囲んだ部品「${name}」`,
      text: name,
      color: "",
      screenId: screen.id,
      screenName: screen.name,
      screenKind: screen.kind,
      orientation: orientationOf(screen),
      frameW: f.w,
      frameH: f.h,
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      xPct: pct(o.x, f.w),
      yPct: pct(o.y, f.h),
      wPct: pct(o.w, f.w),
      hPct: pct(o.h, f.h),
      centerXPct: pct(o.x + o.w / 2, f.w),
      centerYPct: pct(o.y + o.h / 2, f.h),
      linkedCompId: null,
      linkedLabel: noMove ? "" : "移動先",
      toCenterXPct: pct(d.x + d.w / 2, f.w),
      toCenterYPct: pct(d.y + d.h / 2, f.h),
      kind: styleOnly ? ("style" as const) : instr.actionType, // "move"|"text"|"hide"|"delete"
      source: member.source,
      componentId: comp?.id ?? "",
      componentName: name,
      role: comp?.role ?? "",
      appName: comp?.appName ?? "",
      appVersion: comp?.appVersion ?? "",
      appScreen: comp?.appScreen || draft.appScreen || "",
      appUrl: comp?.appUrl ?? "",
      toX: d.x,
      toY: d.y,
      toW: d.w,
      toH: d.h,
      toXPct: pct(d.x, f.w),
      toYPct: pct(d.y, f.h),
      snapLabel: positionLabel(destBox, f),
      groupId,
      groupLabel,
      groupSize: members.length > 1 ? members.length : 0,
      libraryName: "",
      libraryApp: "",
      selector: comp?.selector ?? "",
      codeComponentName: comp?.componentName ?? "",
      sourceFile: comp?.sourceFile ?? "",
      sourcePath: comp?.sourcePath ?? "",
      sourceLine: comp?.sourceLine ?? null,
      sourceColumn: comp?.sourceColumn ?? null,
      styleDiff:
        members.length === 1
          ? styleDiffFor(o, d, comp?.style, draft.styleDraft)
          : styleDiffFor(o, d, comp?.style, undefined),
      distances: distancesFor(d, f, [
        ...neighbors.filter((n) => !memberIds.has(n.id)),
        ...screen.components.map((n) => ({
          id: n.sourceComponentId ?? n.id,
          name: compLabel(n),
          rect: n,
        })),
      ]),
      bundleId: "",
      bundleIndex: 0,
      bundleSize: 0,
      ...v16Defaults(info),
      // v23: the state at pick/box time, not whatever it is at save.
      appState: comp?.appState ?? draft.appState ?? null,
      layout: comp?.layout ?? null,
      destAnchor:
        instr.actionType === "move" && !styleOnly
          ? inferDestAnchor(d, f, [
              ...neighbors,
              ...screen.components.map((n) => ({
                id: n.sourceComponentId ?? n.id,
                name: compLabel(n),
                rect: n,
              })),
            ], new Set([...memberIds] as string[]))
          : null,
      originGap: instr.originGap,
      className: comp?.className ?? "",
      cssVars: comp?.cssVars ?? [],
      selectorCount: comp?.selectorCount ?? null,
      stylePrecision: instr.stylePrecision,
      scopeWidth: instr.scopeWidth,
      scopeTarget: instr.scopeTarget,
      keepConditions: instr.keepConditions,
      intent: instr.intent.trim(),
      newText: instr.actionType === "text" ? instr.newText.trim() : "",
    };
  });
}

// v14 指示束 item: one numbered instruction (move/style/placed/pin)
// waiting to be saved together with the others on the same screen.
interface BundleItem {
  id: string;
  kind: "move" | "style" | "placed" | "pin" | "text" | "hide" | "delete";
  label: string;
  placements: Placement[];
  // Marker anchor inside the frame.
  x: number;
  y: number;
}

// v19: a pin as placed, with the embedded app's screen / scroll /
// viewport captured at tap time (empty/null when the app reports none
// or the screen was not yet confirmed fresh).
interface PendingPin {
  screenId: string;
  x: number;
  y: number;
  appScreen: string;
  appState: AppState | null;
  scrollX: number | null;
  scrollY: number | null;
  appName: string;
  appVersion: string;
  appUrl: string;
  viewportW: number;
  viewportH: number;
}

// Pin placement (kind:"pin"), in a bundle or standalone: carries the
// app screen + scroll position from placement time (v19).
function buildPinPlacement(screen: Screen, pin: PendingPin, text: string): Placement {
  const f = frameOf(screen);
  const pct = (v: number, total: number) => Math.round((v / total) * 1000) / 10;
  const rect = { x: pin.x, y: pin.y, w: 1, h: 1 };
  return {
    compId: "",
    type: "pin",
    label: "ピン",
    text,
    color: "",
    screenId: screen.id,
    screenName: screen.name,
    screenKind: screen.kind,
    orientation: orientationOf(screen),
    frameW: f.w,
    frameH: f.h,
    x: pin.x,
    y: pin.y,
    w: 1,
    h: 1,
    xPct: pct(pin.x, f.w),
    yPct: pct(pin.y, f.h),
    wPct: pct(1, f.w),
    hPct: pct(1, f.h),
    centerXPct: pct(pin.x, f.w),
    centerYPct: pct(pin.y, f.h),
    linkedCompId: null,
    linkedLabel: "",
    toCenterXPct: null,
    toCenterYPct: null,
    kind: "pin",
    source: "pin",
    componentId: "",
    componentName: "",
    role: "",
    appName: pin.appName,
    appVersion: pin.appVersion,
    appScreen: pin.appScreen,
    appUrl: pin.appUrl || (bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : ""),
    toX: null,
    toY: null,
    toW: null,
    toH: null,
    toXPct: null,
    toYPct: null,
    snapLabel: positionLabel(rect, f),
    groupId: "",
    groupLabel: "",
    groupSize: 0,
    libraryName: "",
    libraryApp: "",
    selector: "",
    codeComponentName: "",
    sourceFile: "",
    sourcePath: "",
    sourceLine: null,
    sourceColumn: null,
    styleDiff: [],
    distances: distancesFor(
      rect,
      f,
      screen.components.map((n) => ({
        id: n.sourceComponentId ?? n.id,
        name: compLabel(n),
        rect: n,
      })),
    ),
    bundleId: "",
    bundleIndex: 0,
    bundleSize: 0,
    ...v16Defaults(null),
    // v19: scroll / viewport as they were when the pin was placed,
    // not whatever they are when the feedback is finally saved.
    scrollX: pin.scrollX,
    scrollY: pin.scrollY,
    appState: pin.appState,
    viewportW: pin.viewportW,
    viewportH: pin.viewportH,
  };
}

// v14 実装後照合: compare a saved move/style placement's destination
// with where that control is now (fresh bridge list). Matched by
// componentId, else by unique name+role.
function verifyPlacement(
  pl: Feedback["placements"][number],
  screen: Screen,
  info: BridgeInfo,
): {
  state: "match" | "off" | "missing";
  current: Rect | null;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  dest: Rect;
  hit: BridgeComp | null;
  styleOff: string[];
} {
  const f = frameOf(screen);
  const scaleX = pl.frameW > 0 ? f.w / pl.frameW : 1;
  const scaleY = pl.frameH > 0 ? f.h / pl.frameH : 1;
  const dest: Rect = {
    x: (pl.toX ?? pl.x) * scaleX,
    y: (pl.toY ?? pl.y) * scaleY,
    w: (pl.toW ?? pl.w) * scaleX,
    h: (pl.toH ?? pl.h) * scaleY,
  };
  let hit = pl.componentId
    ? info.components.find((c) => c.id === pl.componentId)
    : undefined;
  if (!hit && pl.componentName) {
    const byName = info.components.filter(
      (c) => c.name === pl.componentName && (!pl.role || c.role === pl.role),
    );
    if (byName.length === 1) hit = byName[0];
  }
  if (!hit) return { state: "missing", current: null, dx: 0, dy: 0, dw: 0, dh: 0, dest, hit: null, styleOff: [] };
  const current = bridgeRectInFrame(screen, info, hit);
  const dx = Math.round(current.x - dest.x);
  const dy = Math.round(current.y - dest.y);
  const dw = Math.round(current.w - dest.w);
  const dh = Math.round(current.h - dest.h);
  // v16: desired style vs measured style, only where the bridge
  // reports a current value (never guessed).
  const styleOff: string[] = [];
  for (const d of pl.styleDiff ?? []) {
    if (d.property === "width" || d.property === "height") continue;
    const cur =
      d.property === "font-size" ? hit.style?.fontSize
      : d.property === "padding" ? hit.style?.padding
      : d.property === "color" ? hit.style?.color
      : d.property === "background-color" ? hit.style?.backgroundColor
      : undefined;
    if (!cur) continue;
    const curPx = parsePx(cur);
    const toPx = parsePx(d.to);
    const off =
      curPx !== null && toPx !== null
        ? Math.abs(curPx - toPx) > 2
        : cur.trim().toLowerCase() !== d.to.trim().toLowerCase();
    if (off) styleOff.push(`${d.property}: 現在 ${cur} → 目標 ${d.to}`);
  }
  const tol = 2; // v16 許容誤差 ±2px
  const off =
    Math.abs(dx) > tol || Math.abs(dy) > tol || Math.abs(dw) > tol || Math.abs(dh) > tol || styleOff.length > 0;
  return { state: off ? "off" : "match", current, dx, dy, dw, dh, dest, hit, styleOff };
}

// v16 照合→再指示パッチ: only the drift beyond ±2px, as copyable text.
function verifyPatchText(
  fb: Feedback,
  screen: Screen,
  info: BridgeInfo,
): { text: string; offCount: number; lines: string[] } {
  const targets = fb.placements.filter((pl) => pl.kind === "move" || pl.kind === "style");
  const lines: string[] = [];
  const patch: string[] = [];
  for (const pl of targets) {
    const v = verifyPlacement(pl, screen, info);
    const who = `「${pl.componentName}」`;
    if (v.state === "missing") {
      lines.push(`${who}見つからない`);
      patch.push(`${who}が見つからない。削除・改名されていないか確認して、指示先（左上 ${Math.round(v.dest.x)},${Math.round(v.dest.y)}・${Math.round(v.dest.w)}×${Math.round(v.dest.h)}）に置く。`);
      continue;
    }
    if (v.state === "match") {
      lines.push(`${who}合っている`);
      continue;
    }
    const bits: string[] = [];
    if (Math.abs(v.dx) > 2) bits.push(v.dx > 0 ? `左へ${v.dx}px` : `右へ${-v.dx}px`);
    if (Math.abs(v.dy) > 2) bits.push(v.dy > 0 ? `上へ${v.dy}px` : `下へ${-v.dy}px`);
    if (Math.abs(v.dw) > 2) bits.push(`幅 ${Math.round(v.current?.w ?? 0)}px → ${Math.round(v.dest.w)}px`);
    if (Math.abs(v.dh) > 2) bits.push(`高さ ${Math.round(v.current?.h ?? 0)}px → ${Math.round(v.dest.h)}px`);
    bits.push(...v.styleOff);
    lines.push(`${who}ずれている（横${v.dx}px・縦${v.dy}px）`);
    const anchor = pl.destAnchor?.summary ? `置き場所は${pl.destAnchor.summary}。` : "";
    const keep = pl.keepConditions?.length ? `維持: ${pl.keepConditions.join("・")}。` : "";
    patch.push(`${who}: ${bits.join("、")}。${anchor}${keep}`);
  }
  const head = `照合パッチ（${fb.appName || fb.projectName} / ${fb.screenName}）: 目標とのズレだけを直す。他は変えない。`;
  return {
    text: patch.length ? [head, ...patch.map((l, i) => `${i + 1}. ${l}`)].join("\n") : "",
    offCount: patch.length,
    lines,
  };
}

// ---- v22 場所を見る: where a feedback row was written ----

// The app screen (and scroll) a feedback row belongs to, from its
// placements (v19+). appScreen "" = not saved (pre-v19 row, or an app
// that reports no screen name): marks only, no navigation.
function placeTargetOf(f: Feedback): {
  appScreen: string;
  appState: AppState | null;
  scrollX: number | null;
  scrollY: number | null;
} {
  const withScreen = f.placements.find((pl) => pl.appScreen);
  const withScroll = f.placements.find(
    (pl) => pl.scrollX !== null && pl.scrollY !== null,
  );
  const scrollFrom =
    withScreen && withScreen.scrollX !== null && withScreen.scrollY !== null
      ? withScreen
      : withScroll;
  // v23: the recorded state of that screen (first placement carrying
  // one); null on pre-v23 rows / apps that report no state.
  const withState = f.placements.find(
    (pl) => pl.appState && (!withScreen || pl.appScreen === withScreen.appScreen),
  );
  return {
    appScreen: withScreen?.appScreen ?? "",
    appState: withState?.appState ?? null,
    scrollX: scrollFrom?.scrollX ?? null,
    scrollY: scrollFrom?.scrollY ?? null,
  };
}

interface PlaceMark {
  key: string;
  kind: "pin" | "origin" | "dest" | "rect";
  rect: Rect;
  label: string;
}

// Marks for 場所を見る, in the screen's current frame px: the pin point,
// a move's origin frame and destination frame, and any other placement's
// frame (style/text/hide/delete/placed; a placed component's linked
// destination too). Placement coords scale from the frame they were
// saved on, like the 照合 overlay.
function placeMarksOf(f: Feedback, screen: Screen): PlaceMark[] {
  const fr = frameOf(screen);
  const marks: PlaceMark[] = [];
  const num = (pl: Feedback["placements"][number]) =>
    pl.bundleIndex > 0 ? `${pl.bundleIndex}. ` : "";
  f.placements.forEach((pl, i) => {
    const sx = pl.frameW > 0 ? fr.w / pl.frameW : 1;
    const sy = pl.frameH > 0 ? fr.h / pl.frameH : 1;
    const origin: Rect = {
      x: pl.x * sx,
      y: pl.y * sy,
      w: Math.max(1, pl.w * sx),
      h: Math.max(1, pl.h * sy),
    };
    const who = pl.componentName || pl.text || pl.label;
    if (pl.kind === "pin") {
      marks.push({
        key: `pin-${i}`,
        kind: "pin",
        rect: { x: origin.x, y: origin.y, w: 1, h: 1 },
        label: `${num(pl)}ピン`,
      });
      return;
    }
    if (pl.kind === "move") {
      marks.push({
        key: `origin-${i}`,
        kind: "origin",
        rect: origin,
        label: `${num(pl)}元「${who}」`,
      });
    } else {
      marks.push({
        key: `rect-${i}`,
        kind: "rect",
        rect: origin,
        label: `${num(pl)}${who ? `「${who}」` : pl.label}`,
      });
    }
    if (pl.toX !== null && pl.toY !== null) {
      marks.push({
        key: `dest-${i}`,
        kind: "dest",
        rect: {
          x: pl.toX * sx,
          y: pl.toY * sy,
          w: Math.max(1, (pl.toW ?? pl.w) * sx),
          h: Math.max(1, (pl.toH ?? pl.h) * sy),
        },
        label: `${num(pl)}移動先${who ? `「${who}」` : ""}`,
      });
    }
  });
  // A pin row with no pin placement (pre-v19): the row's own pin coords.
  if (marks.length === 0 && f.pinX !== null && f.pinY !== null) {
    const pos = pinPosIn(screen, f);
    marks.push({
      key: "pin-row",
      kind: "pin",
      rect: { x: pos.x, y: pos.y, w: 1, h: 1 },
      label: "ピン",
    });
  }
  return marks;
}

// ---- v16 AI投入パッケージ: structured text matching the numbered image ----

function placementDetailLines(pl: Placement | Feedback["placements"][number]): string[] {
  const lines: string[] = [];
  const kindLabel =
    pl.kind === "move" ? "移動" : pl.kind === "style" ? "見た目" : pl.kind === "text" ? "テキスト変更"
    : pl.kind === "hide" ? "非表示" : pl.kind === "delete" ? "削除" : pl.kind === "pin" ? "ピン" : "配置";
  lines.push(`種類: ${kindLabel}${pl.componentName ? `「${pl.componentName}」` : pl.label ? ` ${pl.label}` : ""}${pl.role ? `（${pl.role}）` : ""}`);
  if (pl.appScreen || stateLabel(pl.appState)) {
    lines.push(`場所: ${screenStateLabel(pl.appScreen, pl.appState)}${pl.appState?.innerScroll.length ? `（内側スクロール: ${pl.appState.innerScroll.map((v) => `${v.id} x=${v.x},y=${v.y}`).join(" / ")}）` : ""}`);
  }
  if (pl.kind === "text") lines.push(`新しいテキスト: 「${pl.newText}」`);
  if (pl.kind === "move") {
    lines.push(`現在: 左上 ${Math.round(pl.x)},${Math.round(pl.y)}（${pl.xPct}%,${pl.yPct}%）${Math.round(pl.w)}×${Math.round(pl.h)} → 移動先: 左上 ${Math.round(pl.toX ?? 0)},${Math.round(pl.toY ?? 0)}（${pl.toXPct ?? 0}%,${pl.toYPct ?? 0}%）${Math.round(pl.toW ?? pl.w)}×${Math.round(pl.toH ?? pl.h)}${pl.snapLabel ? `（${pl.snapLabel}）` : ""}`);
    if (pl.destAnchor?.summary) lines.push(`構造上の置き場所: ${pl.destAnchor.summary}。座標のabsolute固定ではなく、レイアウトの中でこの位置関係になるよう実装する`);
    lines.push(pl.originGap === "keep" ? "元の空き場所: 空けたままにする" : "元の空き場所: 詰める");
  }
  const layout = layoutSummary(pl.layout);
  if (layout) lines.push(`元のレイアウト文脈: ${layout}`);
  const diff = styleDiffSummary(pl.styleDiff);
  if (diff) lines.push(`見た目: ${diff}（${pl.stylePrecision === "exact" ? "生px厳守" : "既存トークンに丸めてOK"}）`);
  const dist = distancesSummary(pl.distances);
  if (dist) lines.push(`距離: ${dist}`);
  lines.push(`適用範囲: ${pl.scopeWidth === "this" ? `この画面幅（${pl.frameW}px）のみ` : "全画面幅"}／${pl.scopeTarget === "all-similar" ? "同種すべて" : "この1部品のみ"}`);
  if (pl.keepConditions?.length) lines.push(`変えてはいけない条件: ${pl.keepConditions.join("・")}`);
  if (pl.intent) lines.push(`意図: ${pl.intent}`);
  const ident = [
    pl.componentId ? `id=${pl.componentId}` : "",
    pl.selector ? `selector=${pl.selector}${pl.selectorCount !== null && pl.selectorCount !== undefined ? `（一致${pl.selectorCount}件）` : ""}` : "",
    pl.codeComponentName ? `component=${pl.codeComponentName}` : "",
    pl.sourceFile
      ? `file=${pl.sourceFile}${
          !pl.sourcePath && pl.sourceLine !== null && pl.sourceLine !== undefined
            ? `:${pl.sourceLine}${
                pl.sourceColumn !== null && pl.sourceColumn !== undefined
                  ? `:${pl.sourceColumn}`
                  : ""
              }`
            : ""
        }`
      : "",
    pl.sourcePath
      ? `path=${pl.sourcePath}${
          pl.sourceLine !== null && pl.sourceLine !== undefined
            ? `:${pl.sourceLine}${
                pl.sourceColumn !== null && pl.sourceColumn !== undefined
                  ? `:${pl.sourceColumn}`
                  : ""
              }`
            : ""
        }`
      : "",
    pl.className ? `class="${pl.className}"` : "",
    pl.cssVars?.length ? `CSS変数: ${pl.cssVars.map((v) => `${v.name}:${v.value}`).join("; ")}` : "",
  ].filter(Boolean);
  if (ident.length) lines.push(`特定情報: ${ident.join(" / ")}`);
  return lines;
}

function bundlePackageText(opts: {
  appName: string;
  url: string;
  screen: Screen;
  placements: (Placement | Feedback["placements"][number])[];
  labels?: string[];
}): string {
  const f = frameOf(opts.screen);
  const first = opts.placements[0];
  const head = [
    "mockup-lite 指示パッケージ（画像の番号と対応）",
    `対象: ${opts.appName}${first?.appVersion ? ` ${first.appVersion}` : ""}${first?.appScreen ? ` / ${screenStateLabel(first.appScreen, first.appState)}` : ""}`,
    opts.url ? `URL: ${opts.url}` : "",
    `画面: ${opts.screen.name}（${f.label} ${f.w}×${f.h}）`,
    first && (first.scrollX !== null || first.scrollY !== null)
      ? `スクロール位置: x=${first.scrollX ?? 0}, y=${first.scrollY ?? 0}`
      : "",
    first && first.viewportW ? `埋め込み表示サイズ: ${first.viewportW}×${first.viewportH}` : "",
  ].filter(Boolean);
  // Group by bundleIndex (one instruction may hold several placements).
  const groups = new Map<number, (Placement | Feedback["placements"][number])[]>();
  opts.placements.forEach((pl, i) => {
    const key = pl.bundleIndex > 0 ? pl.bundleIndex : i + 1;
    groups.set(key, [...(groups.get(key) ?? []), pl]);
  });
  const body: string[] = [];
  for (const [num, pls] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    body.push(`\n#${num}${opts.labels?.[num - 1] ? ` ${opts.labels[num - 1]}` : ""}`);
    for (const pl of pls) body.push(...placementDetailLines(pl).map((l) => `  ${l}`));
  }
  return [...head, ...body].join("\n");
}

// ---------------------------------------------------------------- home

function Home({
  onOpen,
}: {
  // placeFeedbackId (v22 場所を見る): open the project, then show where
  // that feedback row was written.
  onOpen: (id: number, placeFeedbackId?: number) => void;
}) {
  const queryClient = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects({}) });
  const [appFilter, setAppFilter] = useState("");
  const openFeedback = useQuery({
    queryKey: ["feedback", "active", appFilter],
    queryFn: () => api.listFeedback({ status: "active", ...(appFilter ? { appName: appFilter } : {}) }),
  });
  const [newName, setNewName] = useState("");
  const [newAppName, setNewAppName] = useState("");
  const [newAppUrl, setNewAppUrl] = useState("");
  const [newAssignee, setNewAssignee] = useState<Assignee>("main");
  const [nameError, setNameError] = useState("");
  const [notice, setNotice] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
    void queryClient.invalidateQueries({ queryKey: ["feedback"] });
  };
  const create = useMutation({
    mutationFn: (v: { name: string; appName: string; appUrl: string; assignee: Assignee }) => api.createProject(v),
    onSuccess: ({ id }) => {
      setNewName("");
      setNewAppName("");
      setNewAppUrl("");
      invalidate();
      onOpen(id);
    },
    onError: (e) => setNotice(`作れませんでした: ${e instanceof Error ? e.message : String(e)}`),
  });
  const rename = useMutation({
    mutationFn: (v: { id: number; name: string }) => api.renameProject(v),
    onSuccess: () => {
      setRenamingId(null);
      invalidate();
    },
    onError: (e) => setNotice(`名前を変えられませんでした: ${e instanceof Error ? e.message : String(e)}`),
  });
  const duplicate = useMutation({
    mutationFn: (id: number) => api.duplicateProject({ id }),
    onSuccess: invalidate,
    onError: (e) => setNotice(`複製できませんでした: ${e instanceof Error ? e.message : String(e)}`),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProject({ id }),
    onSuccess: () => {
      setDeleteId(null);
      invalidate();
    },
    onError: (e) => setNotice(`削除できませんでした: ${e instanceof Error ? e.message : String(e)}`),
  });
  const importMut = useMutation({
    mutationFn: (v: { name: string; appName: string; appUrl: string; assignee: Assignee; data: Doc }) =>
      api.importProject(v),
    onSuccess: ({ id }) => {
      setNotice("読み込みました。");
      invalidate();
      onOpen(id);
    },
    onError: (e) => setNotice(`読み込めませんでした（既存のプロジェクトはそのままです）: ${e instanceof Error ? e.message : String(e)}`),
  });

  async function exportProject(id: number, name: string) {
    try {
      const { project } = await api.getProject({ id });
      download(
        `${name}.mockup.json`,
        new Blob(
          [
            JSON.stringify(
              {
                name: project.name,
                appName: project.appName,
                appUrl: project.appUrl,
                assignee: project.assignee,
                data: project.data,
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
    } catch (e) {
      setNotice(`書き出せませんでした: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function onImportFile(file: File) {
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") throw new Error("JSONの形が違います");
      const obj = parsed as Record<string, unknown>;
      const data = (obj.data ?? obj) as Doc;
      const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : file.name.replace(/\.[^.]+$/, "");
      if (!data || data.version !== 1 || !Array.isArray(data.screens)) {
        throw new Error("mockup-lite のプロジェクトJSONではありません");
      }
      const assignee: Assignee =
        obj.assignee === "dev" || obj.assignee === "eng" ? obj.assignee : "main";
      importMut.mutate({
        name: name.slice(0, 120),
        appName: typeof obj.appName === "string" ? obj.appName.slice(0, 120) : "",
        appUrl: typeof obj.appUrl === "string" ? obj.appUrl.slice(0, 500) : "",
        assignee,
        data,
      });
    } catch (e) {
      setNotice(`読み込めませんでした（既存のプロジェクトはそのままです）: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const list = projects.data?.projects ?? [];
  const deleteTarget = list.find((p) => p.id === deleteId);

  return (
    <div className="min-h-dvh bg-[#0f172a] text-[#e2e8f0]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-safe">
        <div className="flex items-baseline gap-3 pb-1 pt-6">
          <h1 className="text-2xl font-bold">プロジェクト</h1>
          <span className="rounded-full bg-[#1e293b] px-2 py-0.5 font-mono text-xs text-[#94a3b8]">v28</span>
        </div>
        <p className="pb-5 text-sm leading-relaxed text-[#94a3b8]">
          画面枠を置いて、Apple Pencilで描いて、部品を並べて、試作で遷移を確認する。スクショやURL埋め込みの上にも部品を置いて「ここにこのボタンを」と配置で伝えられる。
        </p>

        <form
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) {
              setNameError("プロジェクト名を入れてください");
              return;
            }
            setNameError("");
            create.mutate({
              name: newName.trim(),
              appName: newAppName.trim(),
              appUrl: newAppUrl.trim(),
              assignee: newAssignee,
            });
          }}
        >
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <input
              aria-label="新しいプロジェクト名"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="新しいプロジェクト名（例: ShelfBooks 上バー案）"
              {...FIELDS.createProject.name}
              className="w-full rounded-xl border border-[#334155] bg-[#1e293b] px-3 py-2.5 text-base text-[#e2e8f0] placeholder:text-[#64748b]"
            />
            {nameError && <p className="pt-1 text-sm text-[#fda4af]">{nameError}</p>}
          </div>
          <input
            aria-label="対象アプリ名（空ならプロジェクト名）"
            value={newAppName}
            onChange={(e) => setNewAppName(e.target.value)}
            placeholder="対象アプリ名（任意）"
            {...FIELDS.createProject.appName}
            className="min-w-0 basis-[calc(50%-4px)] rounded-xl border border-[#334155] bg-[#1e293b] px-3 py-2.5 text-base placeholder:text-[#64748b] sm:flex-1 sm:basis-auto"
          />
          <input
            aria-label="対象アプリのURL（任意）"
            value={newAppUrl}
            onChange={(e) => setNewAppUrl(e.target.value)}
            placeholder="URL（任意）"
            {...FIELDS.createProject.appUrl}
            inputMode="url"
            className="min-w-0 basis-[calc(50%-4px)] rounded-xl border border-[#334155] bg-[#1e293b] px-3 py-2.5 text-base placeholder:text-[#64748b] sm:flex-1 sm:basis-auto"
          />
          <label className="flex items-center gap-2 text-sm text-[#94a3b8]">
            担当
            <select
              aria-label="担当"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value as Assignee)}
              className="rounded-xl border border-[#334155] bg-[#1e293b] px-2 py-2.5 text-base text-[#e2e8f0]"
            >
              <option value="main">main</option>
              <option value="dev">dev（数学）</option>
              <option value="eng">eng（英語）</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={create.isPending}
            className="rounded-xl bg-[#2563eb] px-4 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            新規作成
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-xl bg-[#1e293b] px-4 py-2.5 font-medium text-[#e2e8f0]"
          >
            JSONを読み込む
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            aria-label="プロジェクトJSONファイル"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImportFile(f);
              e.target.value = "";
            }}
          />
        </form>
        {notice && (
          <p role="status" className="mt-3 rounded-xl bg-[#1e293b] px-3 py-2 text-sm text-[#fda4af]">
            {notice}
          </p>
        )}

        {projects.isPending && <p className="py-10 text-[#94a3b8]">読み込み中…</p>}
        {projects.error && (
          <div className="py-10">
            <p className="text-[#fda4af]">プロジェクト一覧を読み込めませんでした。</p>
            <button type="button" onClick={() => void projects.refetch()} className="mt-3 rounded-xl bg-[#1e293b] px-4 py-2">
              もう一度読み込む
            </button>
          </div>
        )}
        {projects.data && list.length === 0 && (
          <div className="mt-8 rounded-2xl border border-dashed border-[#334155] px-5 py-10 text-center">
            <p className="text-lg font-semibold">まだプロジェクトがない</p>
            <p className="mx-auto max-w-md pt-2 text-sm leading-relaxed text-[#94a3b8]">
              上の欄に名前を入れて「新規作成」から始める。iPhone・iPad・Webの画面枠を並べて、Pencilで直接描ける。
            </p>
          </div>
        )}

        <ul className="mt-6 space-y-3">
          {list.map((p) => (
            <li key={p.id} className="rounded-2xl bg-[#1e293b] p-4">
              {renamingId === p.id ? (
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!renameText.trim()) {
                      setNotice("プロジェクト名を入れてください。空のままでは保存できない。");
                      return;
                    }
                    rename.mutate({ id: p.id, name: renameText.trim() });
                  }}
                >
                  <input
                    aria-label="プロジェクト名"
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    {...FIELDS.renameProject.name}
                    className="min-w-0 flex-1 rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 text-base"
                  />
                  <button type="submit" className="rounded-lg bg-[#2563eb] px-3 py-2 font-semibold text-white">
                    保存
                  </button>
                  <button type="button" onClick={() => setRenamingId(null)} className="rounded-lg bg-[#0f172a] px-3 py-2">
                    やめる
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <button
                      type="button"
                      data-bridge-skip
                      onClick={() => onOpen(p.id)}
                      className="min-w-0 break-words text-left text-lg font-bold text-white"
                    >
                      {p.name}
                    </button>
                    {p.openFeedback > 0 && (
                      <span className="rounded-full bg-[#e11d48] px-2 py-0.5 text-xs font-semibold text-white">
                        対応待ちの要望 {p.openFeedback}
                      </span>
                    )}
                  </div>
                  <p className="pt-1 text-sm text-[#94a3b8]">
                    対象: {p.appName || p.name} ・ 担当 {ASSIGNEE_LABEL[p.assignee]} ・ 画面 {p.screenCount} 枚 ・ 更新{" "}
                    {fmtDate(p.updatedAt)}
                  </p>
                  {p.appUrl && (
                    <a
                      data-bridge-skip
                      href={p.appUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block max-w-full break-all py-1 text-sm text-[#93c5fd] underline"
                    >
                      {p.appUrl}
                    </a>
                  )}
                  <div className="flex flex-wrap gap-2 pt-3">
                    <button type="button" onClick={() => onOpen(p.id)} className="rounded-lg bg-[#2563eb] px-3 py-1.5 font-semibold text-white">
                      開く
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(p.id);
                        setRenameText(p.name);
                      }}
                      className="rounded-lg bg-[#0f172a] px-3 py-1.5"
                    >
                      名前変更
                    </button>
                    <button type="button" onClick={() => duplicate.mutate(p.id)} className="rounded-lg bg-[#0f172a] px-3 py-1.5">
                      複製
                    </button>
                    <button type="button" onClick={() => void exportProject(p.id, p.name)} className="rounded-lg bg-[#0f172a] px-3 py-1.5">
                      JSON書き出し
                    </button>
                    <button type="button" onClick={() => setDeleteId(p.id)} className="rounded-lg bg-[#0f172a] px-3 py-1.5 text-[#fda4af]">
                      削除
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>

        <section className="mt-10">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold">対応待ちの要望</h2>
            <label className="flex items-center gap-2 text-sm text-[#94a3b8]">
              アプリで絞る
              <select
                aria-label="要望をアプリで絞る"
                value={appFilter}
                onChange={(e) => setAppFilter(e.target.value)}
                className="rounded-lg border border-[#334155] bg-[#1e293b] px-2 py-1.5 text-base text-[#e2e8f0]"
              >
                <option value="">すべてのアプリ</option>
                {[...new Set(list.map((p) => p.appName || p.name))].map((app) => (
                  <option key={app} value={app}>
                    {app}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {(openFeedback.data?.feedback.length ?? 0) === 0 && (
            <p className="pt-3 text-sm text-[#94a3b8]">対応待ちの要望はない。</p>
          )}
            <ul className="mt-3 space-y-2">
              {openFeedback.data?.feedback.map((f) => (
                <li key={f.id} className="rounded-xl bg-[#16213a] px-4 py-3">
                  <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{f.body}</p>
                  <p className="pt-1 text-xs text-[#94a3b8]">
                    {STATUS_LABEL[f.status]} ・ 対象 {f.appName || f.projectName} ・ 担当 {ASSIGNEE_LABEL[f.assignee]} ・{" "}
                    {[f.screenName, f.componentLabel].filter(Boolean).join(" / ") || "場所の指定なし"} ・ {fmtDate(f.createdAt)}
                  </p>
                  {f.placements.length > 0 && (
                    <p className="break-words pt-1.5 text-xs leading-relaxed text-[#fda4af]">
                      置いた部品: {placementSummary(f)}
                    </p>
                  )}
                  {f.reply && <p className="whitespace-pre-wrap break-words pt-2 text-sm text-[#93c5fd]">返答: {f.reply}</p>}
                  {f.projectId !== null && (
                    <span className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(f.projectId as number)}
                        className="rounded-lg bg-[#1e293b] px-3 py-1 text-sm"
                      >
                        プロジェクトを開く
                      </button>
                      {f.screenId && (
                        <button
                          type="button"
                          onClick={() => onOpen(f.projectId as number, f.id)}
                          className="rounded-lg bg-[#1e293b] px-3 py-1 text-sm"
                        >
                          場所を見る
                        </button>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
        </section>
      </main>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center" style={dialogBottomPad} role="dialog" aria-modal="true" aria-label="削除の確認">
          <div className="w-full max-w-sm rounded-2xl bg-[#1e293b] p-5">
            <p className="text-lg font-bold">「{deleteTarget.name}」を削除する？</p>
            <p className="pt-2 text-sm leading-relaxed text-[#94a3b8]">画面・部品・線は戻らない。要望の記録は残る。</p>
            <div className="flex gap-2 pt-5">
              <button type="button" onClick={() => setDeleteId(null)} className="flex-1 rounded-xl bg-[#0f172a] px-4 py-2.5 font-medium">
                やめる
              </button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate(deleteTarget.id)}
                className="flex-1 rounded-xl bg-[#e11d48] px-4 py-2.5 font-semibold text-white disabled:opacity-50"
              >
                削除する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- editor

async function fileToDownscaledBase64(
  file: Blob,
): Promise<{ dataBase64: string; mimeType: "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を処理できませんでした");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("画像を変換できませんでした");
  const buf = new Uint8Array(await blob.arrayBuffer());
  return { dataBase64: bytesToBase64(buf), mimeType: "image/jpeg" };
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// v16 bundle composite overlay: selection frames + numbered markers
// drawn over the red-lines so the image matches the structured text.
interface PngOverlay {
  markers: { x: number; y: number; n: number }[];
  frames: { rect: Rect; label: string; tone: "origin" | "dest" | "placed" }[];
}

async function renderScreenPng(
  screen: Screen,
  bgUrl: string | undefined,
  overlay?: PngOverlay,
  // v19: only the current app screen's red lines go in the image.
  appScreen = "",
  // v23: and only the current state's.
  appState: AppState | null = null,
): Promise<Blob> {
  const f = frameOf(screen);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = f.w * scale;
  canvas.height = f.h * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("PNGを作れませんでした");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, f.w, f.h);
  if (bgUrl) {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = bgUrl;
      await img.decode();
      // Cover-fit, matching the on-screen background.
      const s = Math.max(f.w / img.naturalWidth, f.h / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      ctx.drawImage(img, (f.w - dw) / 2, (f.h - dh) / 2, dw, dh);
    } catch {
      // Background could not be drawn; export the rest.
    }
  }
  const wrap = (text: string, maxWidth: number): string[] => {
    const lines: string[] = [];
    for (const para of text.split("\n")) {
      let line = "";
      for (const ch of para) {
        if (ctx.measureText(line + ch).width > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else line += ch;
      }
      lines.push(line);
    }
    return lines;
  };
  for (const comp of [...screen.components].sort((a, b) => a.z - b.z)) {
    ctx.save();
    if (comp.type === "button" || comp.type === "iconbutton" || comp.type === "tab" || comp.type === "origin") {
      const accent = comp.color || "#2563eb";
      if (comp.type === "origin") {
        ctx.fillStyle = "rgba(225,29,72,0.15)";
        rr(ctx, comp.x, comp.y, comp.w, comp.h, 12);
        ctx.fill();
        ctx.strokeStyle = "#e11d48";
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(comp.x, comp.y);
        ctx.lineTo(comp.x + comp.w, comp.y + comp.h);
        ctx.moveTo(comp.x + comp.w, comp.y);
        ctx.lineTo(comp.x, comp.y + comp.h);
        ctx.strokeStyle = "rgba(225,29,72,0.55)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#be123c";
      } else if (comp.type === "tab") {
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.fillRect(comp.x, comp.y, comp.w, comp.h);
        ctx.fillStyle = accent;
        ctx.fillRect(comp.x, comp.y + comp.h - 4, comp.w, 4);
        ctx.fillStyle = accent;
      } else {
        ctx.fillStyle = accent;
        if (comp.type === "iconbutton") {
          ctx.beginPath();
          ctx.ellipse(comp.x + comp.w / 2, comp.y + comp.h / 2, comp.w / 2, comp.h / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          rr(ctx, comp.x, comp.y, comp.w, comp.h, 12);
          ctx.fill();
        }
        ctx.fillStyle = accent === "#ffffff" ? "#0f172a" : "#ffffff";
      }
      ctx.font = comp.type === "iconbutton" ? "600 24px system-ui, sans-serif" : "600 17px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      wrap(comp.type === "origin" ? `✕ ${comp.text}` : comp.text, comp.w - 16).forEach((line, i, arr) =>
        ctx.fillText(line, comp.x + comp.w / 2, comp.y + comp.h / 2 + (i - (arr.length - 1) / 2) * 22),
      );
    } else if (comp.type === "tabbar") {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(comp.x, comp.y, comp.w, comp.h);
      ctx.strokeStyle = "#e2e8f0";
      ctx.strokeRect(comp.x, comp.y, comp.w, comp.h);
      const items = comp.text.split("/").map((s) => s.trim()).filter(Boolean);
      ctx.font = "13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      (items.length ? items : ["タブ"]).forEach((item, i, arr) => {
        ctx.fillStyle = i === 0 ? comp.color || "#2563eb" : "#64748b";
        ctx.fillText(item, comp.x + (comp.w / arr.length) * (i + 0.5), comp.y + comp.h / 2);
      });
    } else {
      if (comp.type === "card" || comp.type === "input" || comp.type === "list" || comp.type === "image") {
        ctx.fillStyle = comp.type === "image" ? "#f1f5f9" : "#ffffff";
        rr(ctx, comp.x, comp.y, comp.w, comp.h, comp.type === "card" ? 16 : 10);
        ctx.fill();
        ctx.strokeStyle = comp.type === "image" ? "#94a3b8" : "#cbd5e1";
        ctx.setLineDash(comp.type === "image" ? [6, 5] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle =
        comp.type === "input" ? "#94a3b8" : comp.type === "body" ? "#334155" : "#0f172a";
      ctx.font =
        comp.type === "heading"
          ? "700 26px system-ui, sans-serif"
          : comp.type === "list"
            ? "17px system-ui, sans-serif"
            : "16px system-ui, sans-serif";
      ctx.textAlign = comp.type === "image" ? "center" : "left";
      ctx.textBaseline = "top";
      const pad = comp.type === "heading" || comp.type === "body" ? 4 : 14;
      const lines = wrap(comp.text, comp.w - pad * 2);
      const lineH = comp.type === "heading" ? 32 : 23;
      const startY =
        comp.type === "input" || comp.type === "list" || comp.type === "image"
          ? comp.y + comp.h / 2 - (lines.length * lineH) / 2
          : comp.y + 10;
      lines.forEach((line, i) => {
        if (startY + i * lineH < comp.y + comp.h - 6) {
          ctx.fillText(line, comp.type === "image" ? comp.x + comp.w / 2 : comp.x + pad, startY + i * lineH);
        }
      });
    }
    ctx.restore();
  }
  for (const s of screen.strokes) {
    if (s.points.length === 0 || !strokeOnAppScreen(s, appScreen, appState)) continue;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = s.tool === "highlighter" ? 0.32 : 1;
    ctx.lineWidth = s.tool === "highlighter" ? s.width * 3.2 : s.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    s.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    if (s.points.length === 1) {
      const p = s.points[0];
      if (p) ctx.lineTo(p.x + 0.1, p.y + 0.1);
    }
    ctx.stroke();
    ctx.restore();
  }
  for (const origin of screen.components.filter((c) => c.type === "origin" && c.linkedCompId)) {
    const dest = screen.components.find((c) => c.id === origin.linkedCompId);
    if (!dest) continue;
    const x1 = origin.x + origin.w / 2;
    const y1 = origin.y + origin.h / 2;
    const x2 = dest.x + dest.w / 2;
    const y2 = dest.y + dest.h / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.strokeStyle = "#e11d48";
    ctx.fillStyle = "#e11d48";
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(angle) * 24, y2 - Math.sin(angle) * 24);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2 - Math.cos(angle) * 6, y2 - Math.sin(angle) * 6);
    ctx.lineTo(x2 - Math.cos(angle - 0.45) * 26, y2 - Math.sin(angle - 0.45) * 26);
    ctx.lineTo(x2 - Math.cos(angle + 0.45) * 26, y2 - Math.sin(angle + 0.45) * 26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  if (overlay) {
    // URL embeds cannot be captured cross-origin; say so on the image
    // instead of pretending the white frame is the app.
    if (!bgUrl && bgKindOf(screen) === "url" && screen.embedUrl) {
      ctx.save();
      ctx.fillStyle = "#94a3b8";
      ctx.font = "15px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("URL埋め込み（実画面は取り込めないため枠と番号のみ）", f.w / 2, 28);
      ctx.font = "13px system-ui, sans-serif";
      ctx.fillText(screen.embedUrl.slice(0, 90), f.w / 2, 50);
      ctx.restore();
    }
    for (const fr of overlay.frames) {
      ctx.save();
      ctx.strokeStyle = fr.tone === "origin" ? "#e11d48" : fr.tone === "dest" ? "#16a34a" : "#7c3aed";
      ctx.lineWidth = 3;
      ctx.setLineDash(fr.tone === "placed" ? [] : [8, 5]);
      ctx.strokeRect(fr.rect.x, fr.rect.y, fr.rect.w, fr.rect.h);
      ctx.setLineDash([]);
      if (fr.label) {
        ctx.font = "700 13px system-ui, sans-serif";
        const tw = ctx.measureText(fr.label).width + 10;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(fr.rect.x, Math.max(0, fr.rect.y - 20), tw, 20);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(fr.label, fr.rect.x + 5, Math.max(0, fr.rect.y - 20) + 10);
      }
      ctx.restore();
    }
    for (const m of overlay.markers) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(m.x, m.y, 17, 0, Math.PI * 2);
      ctx.fillStyle = "#7c3aed";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(m.n), m.x, m.y + 1);
      ctx.restore();
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNGを作れませんでした");
  return blob;
}

async function exportScreenPng(
  screen: Screen,
  bgUrl: string | undefined,
  projectName: string,
  appScreen = "",
  appState: AppState | null = null,
) {
  download(
    `${projectName}-${screen.name}.png`,
    await renderScreenPng(screen, bgUrl, undefined, appScreen, appState),
  );
}

// Overlay for a bundle (composing or saved): origin/dest frames per
// placement, one numbered marker per instruction.
function bundleOverlay(
  placements: (Placement | Feedback["placements"][number])[],
  markers?: { x: number; y: number }[],
): PngOverlay {
  const frames: PngOverlay["frames"] = [];
  const seen = new Map<number, { x: number; y: number }>();
  placements.forEach((pl, i) => {
    const n = pl.bundleIndex > 0 ? pl.bundleIndex : i + 1;
    if (pl.kind === "move" || pl.kind === "style" || pl.kind === "text" || pl.kind === "hide" || pl.kind === "delete") {
      frames.push({ rect: { x: pl.x, y: pl.y, w: pl.w, h: pl.h }, label: `#${n} ${pl.componentName}`.slice(0, 40), tone: "origin" });
      if (pl.kind === "move" && pl.toX !== null && pl.toY !== null) {
        frames.push({ rect: { x: pl.toX, y: pl.toY, w: pl.toW ?? pl.w, h: pl.toH ?? pl.h }, label: `#${n} 移動先`, tone: "dest" });
        if (!seen.has(n)) seen.set(n, { x: pl.toX + (pl.toW ?? pl.w) / 2, y: pl.toY + (pl.toH ?? pl.h) / 2 });
      } else if (!seen.has(n)) {
        seen.set(n, { x: pl.x + pl.w / 2, y: pl.y + pl.h / 2 });
      }
    } else {
      frames.push({ rect: { x: pl.x, y: pl.y, w: Math.max(pl.w, 24), h: Math.max(pl.h, 24) }, label: `#${n} ${pl.label}`.slice(0, 40), tone: "placed" });
      if (!seen.has(n)) seen.set(n, { x: pl.x + pl.w / 2, y: pl.y + pl.h / 2 });
    }
  });
  return {
    frames,
    markers: markers
      ? markers.map((m, i) => ({ ...m, n: i + 1 }))
      : [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([n, m]) => ({ ...m, n })),
  };
}

interface View {
  scale: number;
  tx: number;
  ty: number;
}
type BoxHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "move";
// v10: every drag carries its pointer, its client-space start (for the
// activation-distance threshold that keeps taps as taps) and whether it
// has activated yet. Until activation nothing moves; after it, only a
// DOM transform moves — state commits once, on pointerup.
interface DragCommon {
  pointerId: number;
  startClient: { x: number; y: number };
  activated: boolean;
  // v18: snap candidates for this drag, built once on first use (the
  // moving rect's size is fixed for every move-type drag) and binary
  // searched per move — no candidate arrays rebuilt per frame.
  snapIndex?: SnapIndex;
}
// v18 snap index: candidate positions (the moving rect's x / y that
// aligns an edge or centre) sorted by `at`, with the guide line to draw.
interface SnapCand {
  at: number;
  guide: number;
}
interface SnapIndex {
  x: SnapCand[];
  y: SnapCand[];
  tol: number;
}
type Gesture =
  | (DragCommon & {
      kind: "pan";
      startX: number;
      startY: number;
      tx: number;
      ty: number;
      curTx: number;
      curTy: number;
      moved: boolean;
      tapDeselect: boolean;
    })
  | (DragCommon & {
      kind: "pinch";
      dist: number;
      midX: number;
      midY: number;
      view: View;
      curView: View;
      canvasLeft: number;
      canvasTop: number;
    })
  | (DragCommon & {
      kind: "dragScreen";
      screenId: string;
      dx: number;
      dy: number;
      startPos: { x: number; y: number };
      lastPos: { x: number; y: number };
    })
  | (DragCommon & {
      kind: "dragComp";
      screenId: string;
      compId: string;
      startPt: { x: number; y: number };
      startRect: Rect;
      lastDelta: { x: number; y: number };
    })
  | { kind: "draw"; screenId: string; pointerId: number }
  | { kind: "erase"; screenId: string; recorded: boolean; pointerId: number }
  // v6 move instruction: a drag that boxes the control / destination by
  // hand (a tap picks / places instead). currentRect is the live box,
  // drawn by direct DOM writes; state only seeds it once.
  | (DragCommon & {
      kind: "box";
      screenId: string;
      start: { x: number; y: number };
      currentRect: Rect;
      moved: boolean;
    })
  // v10 grab-and-drag an existing control: "bridgePick" grabs a bridge
  // component in pick stage (release = its destination; a tap still just
  // picks it), "carry" grabs the already-picked/boxed origin in dest
  // stage and carries it to the destination. Origin stays as the faint
  // trace; the ghost is what follows the finger.
  | (DragCommon & {
      kind: "dragMove";
      mode: "bridgePick" | "carry";
      screenId: string;
      startPt: { x: number; y: number };
      origin: Rect;
      // bridgePick + addingMore: origin is the union of all members;
      // memberRect is the newly grabbed control's own rect.
      memberRect?: Rect;
      comp: MoveDraft["comp"];
      label: string;
      lastDelta: { x: number; y: number };
    })
  // Adjusting a boxed origin/destination or a placed component:
  // corner/edge handles resize, dragging inside moves. Finger and pen
  // alike; never draws a line. lastRect is the live rect (ghost only).
  | (DragCommon & {
      kind: "adjustBox";
      screenId: string;
      which: "origin" | "dest" | "comp";
      compId?: string;
      handle: BoxHandle;
      startPt: { x: number; y: number };
      startRect: Rect;
      lastRect: Rect;
    })
  // v8 lasso: pen/finger loop selecting components and strokes.
  | { kind: "lasso"; screenId: string; points: { x: number; y: number }[]; pointerId: number }
  // v8 dragging a multi-selection / group (components + strokes together).
  | (DragCommon & {
      kind: "dragSelection";
      screenId: string;
      startPt: { x: number; y: number };
      compStarts: { id: string; x: number; y: number }[];
      strokeStarts: { id: string; points: { x: number; y: number }[] }[];
      bbox: Rect;
      lastDelta: { x: number; y: number };
    });

// v10 drag ghost: rendered once when a drag activates, then moved purely
// by DOM transform writes. Items sit at their start rects inside a
// bbox-sized container; the container's translate3d is the drag delta.
interface DragVisualItem {
  key: string;
  rect: Rect;
  label: string;
  tone: "bridge" | "placed" | "origin" | "dest";
  comp?: Comp;
}
interface DragVisual {
  screenId: string;
  bbox: Rect;
  items: DragVisualItem[];
  strokes: Stroke[];
  // Faint origin trace + arrow (existing-control drags).
  trace: boolean;
  // Placed components to fade while their ghost is being dragged.
  compIds: string[];
  // Which move box to fade (its ghost is being dragged instead).
  boxWhich: "origin" | "dest" | null;
  // Resize drags size the ghost container directly instead of translating.
  resize: boolean;
}

// v8 in-app clipboard: components/strokes or a move instruction, copied
// with relative position/size so paste works across frames.
type Clipboard =
  | {
      kind: "objects";
      comps: Comp[];
      strokes: Stroke[];
      bbox: Rect;
      frameW: number;
      frameH: number;
      label: string;
    }
  | { kind: "move"; draft: MoveDraft; frameW: number; frameH: number; label: string };

// Editor height: the SDK root pads for the host header / bottom bar, so a
// plain 100dvh overflows by those insets (top bar cut off on phones) and
// h-full collapses (the root only has min-height). Subtract the same vars.
const EDITOR_HEIGHT =
  "calc(100dvh - var(--header-height, 0px) - max(var(--bottom-padding, 0px), var(--twsa-safe-area-inset-bottom, 0px)))";
const btn = "rounded-lg bg-[#1e293b] px-3 py-1.5 text-sm font-medium text-[#e2e8f0] disabled:opacity-40";
const btnPrimary = "rounded-lg bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40";
// v9: small pill buttons for the guidance pill / object panel.
const btnSmall =
  "whitespace-nowrap rounded-full bg-[#1e293b] px-2.5 py-1 text-xs font-medium text-[#e2e8f0] disabled:opacity-40";
// v15: tiny buttons for the pick guidance pill (min-h-0 beats the base
// 2.25rem button floor so the pill stays one short line + one button row).
const btnTiny =
  "min-h-0 whitespace-nowrap rounded-full bg-[#1e293b] px-2.5 py-1.5 text-[11px] font-medium leading-4 text-[#e2e8f0] disabled:opacity-40";
const btnTinyPrimary =
  "min-h-0 whitespace-nowrap rounded-full bg-[#e11d48] px-2.5 py-1.5 text-[11px] font-semibold leading-4 text-white disabled:opacity-40";
const inputCls =
  "rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 text-base text-[#e2e8f0] placeholder:text-[#64748b]";

function Editor({
  id,
  onBack,
  initialPlaceFeedbackId,
}: {
  id: number;
  onBack: () => void;
  // v22: feedback row whose 場所を見る was pressed on the home list;
  // shown once, right after the project loads.
  initialPlaceFeedbackId?: number | null;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["project", id], queryFn: () => api.getProject({ id }) });
  const savedPartsQuery = useQuery({
    queryKey: ["savedParts"],
    queryFn: () => api.listSavedParts({}),
  });
  const savedParts = savedPartsQuery.data?.parts ?? [];

  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [appName, setAppName] = useState("");
  const [appUrl, setAppUrl] = useState("");
  const [assignee, setAssignee] = useState<Assignee>("main");
  const [doc, setDocState] = useState<Doc>({ version: 1, screens: [] });
  const [bgUrls, setBgUrls] = useState<Record<string, string>>({});
  const [view, setViewState] = useState<View>({ scale: 0.55, tx: 32, ty: 56 });
  const [activeScreenId, setActiveScreenId] = useState<string | null>(null);
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  // v8 multi-selection (lasso / tap-toggle / group): ids on the active
  // screen; selectedCompId stays the primary (last touched) component.
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [lassoPoints, setLassoPoints] = useState<{ x: number; y: number }[] | null>(null);
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  // Bridge component under / near the pointer: only its frame + label
  // show (v8). v24: this is a direct-DOM element, not state — hovering
  // across controls used to re-render the whole editor per component.
  const hoverInfoRef = useRef<{
    id: string;
    name: string;
    rect: Rect;
    picked: boolean;
  } | null>(null);
  const hoverFrameElRef = useRef<HTMLDivElement | null>(null);
  const hoverLabelElRef = useRef<HTMLSpanElement | null>(null);
  const applyHoverFrame = () => {
    const el = hoverFrameElRef.current;
    const info = hoverInfoRef.current;
    if (!el) return;
    if (!info) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    el.style.left = `${info.rect.x}px`;
    el.style.top = `${info.rect.y}px`;
    el.style.width = `${info.rect.w}px`;
    el.style.height = `${info.rect.h}px`;
    el.style.borderColor = info.picked ? "rgba(225,29,72,0.8)" : "rgba(37,99,235,0.8)";
    el.style.backgroundColor = info.picked ? "transparent" : "rgba(37,99,235,0.05)";
    const label = hoverLabelElRef.current;
    if (label) {
      label.textContent = info.name;
      label.style.backgroundColor = info.picked ? "#e11d48" : "#2563eb";
    }
  };
  const showHoverFrame = (id: string, name: string, rect: Rect, picked: boolean) => {
    hoverInfoRef.current = { id, name, rect, picked };
    applyHoverFrame();
  };
  const clearHoverFrame = () => {
    hoverInfoRef.current = null;
    applyHoverFrame();
  };
  // v10 drag ghost (set once on activation, cleared on drop/cancel; the
  // per-move motion is direct DOM transform writes, never state).
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  // v18: any activated drag (ghost drags, screen drag, pan, pinch).
  // While true the canvas carries a transparent cover over the embeds,
  // shadows/blur are off, and the guidance panel auto-folds.
  const [dragActive, setDragActive] = useState(false);
  // v18: guidance panel folded to a small pill by the user; remembered
  // on this device. Auto-fold during a drag is separate (dragActive)
  // and restores the remembered state on release.
  const [guidanceCollapsed, setGuidanceCollapsedState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("mockup-lite:guidance-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const setGuidanceCollapsed = useCallback((v: boolean) => {
    setGuidanceCollapsedState(v);
    try {
      window.localStorage.setItem("mockup-lite:guidance-collapsed", v ? "1" : "0");
    } catch {
      // storage unavailable: the fold still applies for this session
    }
  }, []);
  const guidanceFolded = guidanceCollapsed || dragActive;
  // Short message inside the single guidance bar (move / lasso), so the
  // general notice never overlaps it (v8 declutter).
  const [moveNotice, setMoveNotice] = useState("");
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("#dc2626");
  const [widthIdx, setWidthIdx] = useState(1);
  const [draft, setDraftState] = useState<Stroke | null>(null);
  // Mirror for pointerup: rAF-coalesced moves may not have re-rendered yet
  // when the pen lifts, and the committed stroke must include them.
  const draftRef = useRef<Stroke | null>(null);
  // v24: the draft line's polyline + its points string, appended to
  // directly per pen point (no setState, no editor re-render per
  // frame while drawing).
  const draftLineElRef = useRef<SVGPolylineElement | null>(null);
  const draftPointsStrRef = useRef("");
  const setDraft = (
    next: Stroke | null | ((d: Stroke | null) => Stroke | null),
  ) => {
    const value =
      typeof next === "function"
        ? (next as (d: Stroke | null) => Stroke | null)(draftRef.current)
        : next;
    draftRef.current = value;
    draftPointsStrRef.current = value
      ? value.points.map((pt) => `${pt.x},${pt.y}`).join(" ")
      : "";
    setDraftState(value);
  };
  const [menuOpen, setMenuOpen] = useState<null | "add" | "parts" | "more">(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinMode, setPinMode] = useState(false);
  // URL-embed interaction: "operate" lets touches reach the iframe,
  // "annotate" puts a transparent layer over it for pen / pins / pan,
  // "select" (v6) picks the app's real controls via the bridge protocol.
  // v20: every project opens in 操作 mode; the mode is never restored
  // from last time (the Editor remounts per project, and nothing stores
  // it). v21: the toggle offers 操作 / 部品選択 only; 赤入れ (annotate)
  // is entered from the pencil button and left by pressing it again or
  // by picking 操作 / 部品選択.
  const [embedMode, setEmbedModeState] = useState<"operate" | "annotate" | "select">("operate");
  // v6 bridge state per embed screen + the move instruction being composed.
  const [bridge, setBridge] = useState<Record<string, BridgeInfo>>({});
  // v12: last event.origin seen on any bridge-shaped message, matched or
  // not, for the failure diagnosis (null = nothing has arrived yet).
  const [lastBridgeOrigin, setLastBridgeOrigin] = useState<string | null>(null);
  // v17: raw message record (see BridgeRawDiag). The ref is the truth
  // and updates on every message event; the state is only a rendering
  // snapshot, refreshed when 診断 opens and on each message while it
  // stays open, so unrelated messages do not re-render the editor.
  const bridgeRawDiagRef = useRef<BridgeRawDiag>(emptyBridgeRawDiag);
  const [bridgeRawDiag, setBridgeRawDiag] = useState<BridgeRawDiag>(emptyBridgeRawDiag);
  const [moveDraft, setMoveDraftState] = useState<MoveDraft | null>(null);
  const [moveComment, setMoveComment] = useState("");
  const [boxDraftRect, setBoxDraftRect] = useState<Rect | null>(null);
  // Which 囲み枠 the オブジェクト panel acts on (last drawn / grabbed).
  const [activeBox, setActiveBox] = useState<"origin" | "dest" | null>(null);
  // v9: the オブジェクト panel folds down to a small pill on request; it
  // reopens by itself once nothing is selected any more.
  const [objectPanelCollapsed, setObjectPanelCollapsed] = useState(false);
  const [embedDraft, setEmbedDraft] = useState("");
  const [embedDraftFor, setEmbedDraftFor] = useState<string | null>(null);
  const [embedChecks, setEmbedChecks] = useState<
    Record<string, { verdict: "ok" | "blocked" | "unknown"; reason: string }>
  >({});
  const [embedNonce, setEmbedNonce] = useState<Record<string, number>>({});
  const [embedSlow, setEmbedSlow] = useState<Record<string, boolean>>({});
  // v11: loadKey of the iframe that fired onLoad, and of a slow-guidance
  // the user dismissed ("表示されている"), per screen.
  const [embedLoadedKey, setEmbedLoadedKey] = useState<Record<string, string>>({});
  const [embedSlowDismissed, setEmbedSlowDismissed] = useState<Record<string, string>>({});
  const [pendingPin, setPendingPin] = useState<PendingPin | null>(null);
  // v14 指示束 being composed on one screen (numbered markers on canvas).
  const [bundle, setBundle] = useState<{ screenId: string; items: BundleItem[] } | null>(null);
  // v14 実装後照合: feedback row whose move/style placements are overlaid
  // on its screen against a freshly fetched component list.
  const [verifyFeedbackId, setVerifyFeedbackId] = useState<number | null>(null);
  // v22 場所を見る: the feedback row being shown in place. Marks render
  // only in "shown" (the embed answered ok) or "marks" (no saved screen
  // name / not a URL embed — marks only, with a note); while "waiting"
  // and after "failed" no marks sit on a possibly wrong screen.
  const [placeView, setPlaceView] = useState<{
    feedbackId: number;
    screenId: string;
    appScreen: string;
    status: "waiting" | "shown" | "failed" | "marks";
    message: string;
  } | null>(null);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackTab, setFeedbackTab] = useState<"active" | "done">("active");
  const [notice, setNotice] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [histLen, setHistLen] = useState({ past: 0, future: 0 });
  const [prototype, setPrototype] = useState<{ screenId: string; stack: string[] } | null>(null);
  const [deleteScreenId, setDeleteScreenId] = useState<string | null>(null);
  const [winSize, setWinSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  // v14: pen tools live in the top bar (no floating pencil case);
  // on phone widths colour/width fold behind one toggle.
  const [penOptionsOpen, setPenOptionsOpen] = useState(false);
  // v15: the 見た目 adjust row starts folded; it opens only from its
  // button in the guidance pill and folds again on close / new pick.
  const [styleOpen, setStyleOpen] = useState(false);
  // v15: bridge-failure diagnosis folds behind a 診断 toggle.
  // v17: the ref mirror lets the message handler know whether to
  // mirror the raw record into state, and opening 診断 snapshots the
  // ref so the count/last message are current as of the tap.
  const [bridgeDiagOpen, setBridgeDiagOpenState] = useState(false);
  const bridgeDiagOpenRef = useRef(false);
  const setBridgeDiagOpen = useCallback(
    (next: boolean | ((v: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(bridgeDiagOpenRef.current) : next;
      bridgeDiagOpenRef.current = value;
      if (value) setBridgeRawDiag({ ...bridgeRawDiagRef.current });
      setBridgeDiagOpenState(value);
    },
    [],
  );
  // v16: folded 詳細 row in the guidance pill (keep-conditions, intent,
  // scope, origin gap, style precision, instruction kind).
  const [instrOpen, setInstrOpen] = useState(false);
  // v16 AI投入パッケージ overlay (numbered image + structured text).
  const [packageView, setPackageView] = useState<{
    screenId: string;
    text: string;
    placements: Placement[];
    markers?: { x: number; y: number }[];
  } | null>(null);

  const docRef = useRef(doc);
  const viewRef = useRef(view);
  const nameRef = useRef(name);
  const canvasRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  // v10 direct-DOM drag plumbing: ghost/guide/arrow/world/screen-wrap
  // nodes written during a drag without touching React state, plus the
  // rAF-coalesced pointermove queue.
  const dragGhostRef = useRef<HTMLDivElement>(null);
  // v18: bridge components mapped into frame px, cached by bridge-info
  // identity + frame size (hover / hit-test / snap / frame rendering
  // used to re-map every rect on every move and render).
  const bridgeMappedCacheRef = useRef<{
    screenId: string;
    info: BridgeInfo;
    w: number;
    h: number;
    mapped: { c: BridgeComp; r: Rect }[];
  } | null>(null);
  const dragArrowRef = useRef<SVGLineElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const screenWrapRefs = useRef(new Map<string, HTMLDivElement>());
  const boxDraftElRef = useRef<HTMLDivElement>(null);
  const lassoPolyRef = useRef<SVGPolygonElement>(null);
  const canvasRectRef = useRef<{ left: number; top: number } | null>(null);
  const pendingMovesRef = useRef<
    { clientX: number; clientY: number; pointerId: number; pointerType: string }[]
  >([]);
  const moveRafRef = useRef(0);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const penDownRef = useRef(false);
  const pastRef = useRef<Doc[]>([]);
  const futureRef = useRef<Doc[]>([]);
  const lastSavedRef = useRef("");
  const loadedRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const embedCheckingRef = useRef(new Set<string>());
  const embedLoadedRef = useRef(new Set<string>());
  const iframeRefs = useRef(new Map<string, HTMLIFrameElement>());
  const bridgeRef = useRef(bridge);
  const moveDraftRef = useRef<MoveDraft | null>(null);
  const embedModeRef = useRef(embedMode);
  const bridgeTimersRef = useRef(new Map<string, number>());
  const bridgeRetryTimersRef = useRef(new Map<string, number>());
  // v12: requestIds whose components reply was already applied, so the
  // "*" retry cannot apply the same reply twice.
  const bridgeHandledReqRef = useRef(new Set<string>());
  const setMoveDraft = useCallback((next: MoveDraft | null) => {
    moveDraftRef.current = next;
    setMoveDraftState(next);
  }, []);
  // v22 場所を見る: the one navigate request in flight (or queued until
  // the embed's ready/load). timers: overall deadline, "*" retry and
  // no-answer timeout; sends caps re-sends on ready/load flushes.
  const navigatePendingRef = useRef<{
    requestId: string;
    screenId: string;
    feedbackId: number;
    appScreen: string;
    appState: AppState | null;
    scrollX: number | null;
    scrollY: number | null;
    sends: number;
    sentAt: number;
    // Overall deadline (from the 場所を見る tap, never extended) plus
    // the current send's retry / no-answer timers (reset on re-send).
    deadlineTimer: number;
    sendTimers: number[];
  } | null>(null);
  const clearNavigatePending = useCallback(() => {
    const pending = navigatePendingRef.current;
    if (pending) {
      window.clearTimeout(pending.deadlineTimer);
      for (const t of pending.sendTimers) window.clearTimeout(t);
    }
    navigatePendingRef.current = null;
  }, []);
  const failNavigate = useCallback(
    (feedbackId: number, message: string) => {
      clearNavigatePending();
      setPlaceView((prev) =>
        prev && prev.feedbackId === feedbackId
          ? { ...prev, status: "failed", message }
          : prev,
      );
    },
    [clearNavigatePending],
  );
  // Send (or re-send) the pending navigate request. Like the component
  // request (v12) it goes to the embed origin first and retries to "*"
  // after 1.2s, so an opaque-origin embed still receives it; the payload
  // is only the app's own screen name and the saved scroll position.
  // No navigated answer within 4.5s of a send = the app cannot jump.
  const sendNavigate = useCallback(() => {
    const pending = navigatePendingRef.current;
    if (!pending) return;
    const screen = docRef.current.screens.find((s) => s.id === pending.screenId);
    if (!screen?.embedUrl) return;
    let origin: string;
    try {
      origin = new URL(screen.embedUrl).origin;
    } catch {
      return;
    }
    for (const t of pending.sendTimers) window.clearTimeout(t);
    pending.sendTimers = [];
    pending.sends += 1;
    pending.sentAt = Date.now();
    const msg = {
      type: "mockup-lite:navigate",
      protocol: 1,
      requestId: pending.requestId,
      screen: pending.appScreen,
      // v23: restore the state too (open modal / tab / panels / inner
      // scroll); null on pre-v23 rows and apps reporting no state.
      state: pending.appState,
      scrollX: pending.scrollX,
      scrollY: pending.scrollY,
    };
    iframeRefs.current.get(screen.id)?.contentWindow?.postMessage(msg, origin);
    pending.sendTimers.push(
      window.setTimeout(() => {
        if (navigatePendingRef.current?.requestId !== pending.requestId) return;
        iframeRefs.current.get(screen.id)?.contentWindow?.postMessage(msg, "*");
      }, 1200),
    );
    pending.sendTimers.push(
      window.setTimeout(() => {
        if (navigatePendingRef.current?.requestId !== pending.requestId) return;
        failNavigate(pending.feedbackId, "このアプリはまだ場所へ飛べない");
      }, 4500),
    );
  }, [failNavigate]);
  // The embed announced ready or finished loading: a queued navigate
  // goes out now. A request already sent into a document that has since
  // been replaced (ready/load well after the send) is re-sent, capped.
  const flushNavigate = useCallback(
    (screenId: string) => {
      const pending = navigatePendingRef.current;
      if (!pending || pending.screenId !== screenId) return;
      if (pending.sends === 0 || (pending.sends < 3 && Date.now() - pending.sentAt > 1500)) {
        sendNavigate();
      }
    },
    [sendNavigate],
  );
  const closePlaceView = useCallback(() => {
    clearNavigatePending();
    setPlaceView(null);
  }, [clearNavigatePending]);
  useEffect(() => {
    bridgeRef.current = bridge;
  }, [bridge]);
  useEffect(() => {
    embedModeRef.current = embedMode;
  }, [embedMode]);

  // v13: a release that lands outside the canvas (pointer capture lost,
  // or the up target is a guidance pill that stops propagation) must not
  // leave pen/pointer/gesture state stuck — a stuck penDown silently
  // ignored every later touch, which reads as "cannot grab anything".
  // The canvas handlers run first (bubble order) and clear the gesture,
  // so this only fires its cleanup when they never saw the release.
  useEffect(() => {
    const onRelease = (e: PointerEvent) => {
      pointersRef.current.delete(e.pointerId);
      if (e.pointerType === "pen") penDownRef.current = false;
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      gestureRef.current = null;
      setDragVisual(null);
      setDragActive(false);
      if (gesture.kind === "lasso") setLassoPoints(null);
      if (gesture.kind === "box") setBoxDraftRect(null);
      if (gesture.kind === "draw") setDraft(null);
      if (gesture.kind === "dragScreen") {
        const el = screenWrapRefs.current.get(gesture.screenId);
        if (el) el.style.transform = "";
      }
      if (gesture.kind === "pan" || gesture.kind === "pinch") {
        const el = worldRef.current;
        if (el) {
          const v = viewRef.current;
          el.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.scale})`;
        }
      }
    };
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
    return () => {
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onRelease);
    };
    // setDraft is a stable-enough local setter (writes refs + state).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // v7/v9/v14: picking an existing control (部品選択 mode, a hand-boxing
  // draft on ANY screen kind — screenshot, URL embed or plain — or
  // lasso) disables the top-bar pen tools and pen drawing/erasing until
  // the pick is saved or cancelled. This depends only on the pick
  // state, never on the active screen's background kind.
  const selecting = embedMode === "select" || moveDraft !== null || tool === "lasso";

  // v15: a fresh pick (or no pick) starts with 見た目 / 診断 folded.
  useEffect(() => {
    if (!moveDraft || moveDraft.stage === "pick" || moveDraft.stage === "origin") {
      setStyleOpen(false);
    }
    if (!moveDraft) {
      setBridgeDiagOpen(false);
      setInstrOpen(false);
    }
  }, [moveDraft]);

  const setDoc = useCallback((next: Doc) => {
    docRef.current = next;
    setDocState(next);
  }, []);
  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  useEffect(() => {
    nameRef.current = name;
  }, [name]);
  useEffect(() => {
    const onResize = () => {
      canvasRectRef.current = null;
      setWinSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const fitView = useCallback(
    (screens: Screen[]) => {
      const el = canvasRef.current;
      if (!el || screens.length === 0) {
        setView({ scale: 0.55, tx: 32, ty: 56 });
        return;
      }
      const minX = Math.min(...screens.map((s) => s.x));
      const minY = Math.min(...screens.map((s) => s.y - 48));
      const maxX = Math.max(...screens.map((s) => s.x + frameOf(s).w));
      const maxY = Math.max(...screens.map((s) => s.y + frameOf(s).h));
      const pad = el.clientWidth < 640 ? 10 : 28;
      const scale = Math.min(
        1.1,
        Math.max(0.06, Math.min((el.clientWidth - pad * 2) / (maxX - minX), (el.clientHeight - pad * 2) / (maxY - minY))),
      );
      setView({
        scale,
        tx: (el.clientWidth - (maxX - minX) * scale) / 2 - minX * scale,
        ty: (el.clientHeight - (maxY - minY) * scale) / 2 - minY * scale,
      });
    },
    [setView],
  );

  // Load once per project; later refetches (feedback, autosave) must not
  // overwrite the document being edited.
  useEffect(() => {
    if (!query.data || loadedRef.current) return;
    loadedRef.current = true;
    const p = query.data.project;
    const loadedDoc = p.data as Doc;
    setName(p.name);
    nameRef.current = p.name;
    setAppName(p.appName);
    setAppUrl(p.appUrl);
    setAssignee(p.assignee);
    setDoc(loadedDoc);
    setBgUrls(Object.fromEntries(p.backgrounds.map((b) => [b.screenId, b.url])));
    setActiveScreenId(loadedDoc.screens[0]?.id ?? null);
    lastSavedRef.current = JSON.stringify({ name: p.name, data: loadedDoc });
    setLoaded(true);
  }, [query.data, setDoc, fitView]);

  // Initial fit once the editor (and its canvas) has actually rendered;
  // a rAF from the load effect can fire before that commit and miss.
  useEffect(() => {
    if (loaded) fitView(docRef.current.screens);
  }, [loaded, fitView]);

  const saveNow = useCallback(async () => {
    const payload = { id, name: nameRef.current.trim() || "無題", data: docRef.current };
    const key = JSON.stringify({ name: payload.name, data: payload.data });
    if (key === lastSavedRef.current) return;
    setSaveState("saving");
    try {
      await api.saveProject(payload);
      lastSavedRef.current = key;
      setSaveState("saved");
      setSaveError("");
    } catch (e) {
      setSaveState("error");
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  }, [id]);

  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => void saveNow(), 700);
    return () => clearTimeout(t);
  }, [doc, name, loaded, saveNow]);

  const pushHistory = useCallback(() => {
    pastRef.current = [...pastRef.current.slice(-59), docRef.current];
    futureRef.current = [];
    setHistLen({ past: pastRef.current.length, future: 0 });
  }, []);
  const commit = useCallback(
    (next: Doc, record = true) => {
      if (record) pushHistory();
      setDoc(next);
    },
    [pushHistory, setDoc],
  );
  const undo = useCallback(() => {
    const prev = pastRef.current[pastRef.current.length - 1];
    if (!prev) return;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [...futureRef.current, docRef.current];
    setHistLen({ past: pastRef.current.length, future: futureRef.current.length });
    setDoc(prev);
  }, [setDoc]);
  const redo = useCallback(() => {
    const next = futureRef.current[futureRef.current.length - 1];
    if (!next) return;
    futureRef.current = futureRef.current.slice(0, -1);
    pastRef.current = [...pastRef.current, docRef.current];
    setHistLen({ past: pastRef.current.length, future: futureRef.current.length });
    setDoc(next);
  }, [setDoc]);

  const updateScreen = useCallback(
    (screenId: string, fn: (s: Screen) => Screen, record = false) => {
      const next: Doc = {
        version: 1,
        screens: docRef.current.screens.map((s) => (s.id === screenId ? fn(s) : s)),
      };
      if (record) pushHistory();
      setDoc(next);
    },
    [pushHistory, setDoc],
  );

  const activeScreen = doc.screens.find((s) => s.id === activeScreenId) ?? null;
  const selectedComp =
    activeScreen?.components.find((c) => c.id === selectedCompId) ?? null;
  // Keep the URL input in sync with the active screen (without clobbering
  // typing: only resync when the target screen changes).
  useEffect(() => {
    if (activeScreen && embedDraftFor !== activeScreen.id) {
      setEmbedDraftFor(activeScreen.id);
      setEmbedDraft(activeScreen.embedUrl ?? "");
    }
  }, [activeScreen, embedDraftFor]);

  // Ask the server whether each embedded URL allows framing, so a blocked
  // site shows an explanation instead of a silent blank frame.
  useEffect(() => {
    for (const screen of doc.screens) {
      if (bgKindOf(screen) !== "url" || !screen.embedUrl) continue;
      const url = screen.embedUrl;
      if (embedChecks[url] || embedCheckingRef.current.has(url)) continue;
      embedCheckingRef.current.add(url);
      void api
        .checkEmbedUrl({ url })
        .then((r) => setEmbedChecks((prev) => ({ ...prev, [url]: r })))
        .catch(() =>
          setEmbedChecks((prev) => ({
            ...prev,
            [url]: { verdict: "unknown", reason: "読み込み確認ができなかった。" },
          })),
        )
        .finally(() => embedCheckingRef.current.delete(url));
    }
  }, [doc.screens, embedChecks]);

  // ---- v6 bridge: ask the embedded app for its real controls.
  // v12: the request goes to the embed URL's own origin first; if no
  // component list comes back, it is resent to "*" (an opaque-origin
  // child never matches its URL origin). The request carries no user
  // data — only type/protocol/requestId — and duplicate replies to the
  // same requestId are dropped on receipt.
  // v19: every request marks the known screen stale until a reply
  // confirms where the app is NOW (the user may have operated it to
  // another screen meanwhile). invalidate additionally discards the
  // old component list outright — entering 部品選択, a ready announce
  // (fresh document) and restart/verify — so the previous screen's
  // controls are never pickable. The last screen NAME is kept for
  // display / stroke visibility until the reply replaces it; only
  // recording (pin/stroke/placement) waits for freshness. v24: this
  // is only ever called at discrete moments (mode switch, 部品選択
  // entry, ready, active-frame change, 場所を見る, restart/verify) —
  // never on a timer while operating.
  const requestBridgeComponents = useCallback(
    (screen: Screen, opts?: { invalidate?: boolean }) => {
      if (!screen.embedUrl) return;
      const iframe = iframeRefs.current.get(screen.id);
      let origin: string;
      try {
        origin = new URL(screen.embedUrl).origin;
      } catch {
        return;
      }
      setBridge((prev) => {
        const cur = prev[screen.id] ?? emptyBridge;
        if (opts?.invalidate) {
          return {
            ...prev,
            [screen.id]: {
              ...cur,
              status: "waiting",
              stale: true,
              components: [],
            },
          };
        }
        if (cur.stale) return prev;
        return {
          ...prev,
          [screen.id]: {
            ...cur,
            stale: true,
            status: cur.status === "ready" ? "ready" : "waiting",
          },
        };
      });
      const requestId = uid();
      const msg = { type: "mockup-lite:request-components", protocol: 1, requestId };
      iframe?.contentWindow?.postMessage(msg, origin);
      const oldRetry = bridgeRetryTimersRef.current.get(screen.id);
      if (oldRetry) window.clearTimeout(oldRetry);
      bridgeRetryTimersRef.current.set(
        screen.id,
        window.setTimeout(() => {
          const cur = bridgeRef.current[screen.id] ?? emptyBridge;
          // A fresh reply landed meanwhile: nothing to retry. (Before
          // v19 this only checked status, so re-requesting after
          // operating to another screen never retried to "*".)
          if (cur.status === "ready" && !cur.stale) return;
          iframeRefs.current.get(screen.id)?.contentWindow?.postMessage(msg, "*");
        }, 1200),
      );
      const old = bridgeTimersRef.current.get(screen.id);
      if (old) window.clearTimeout(old);
      // No components and no ready notice in time = no bridge on this
      // URL; the UI then guides the user to boxing the control by hand,
      // and the screen name goes back to unknown (frame-attached).
      bridgeTimersRef.current.set(
        screen.id,
        window.setTimeout(() => {
          setBridge((prev) => {
            const cur = prev[screen.id] ?? emptyBridge;
            if ((cur.status === "ready" && !cur.stale) || cur.readySeen) return prev;
            return {
              ...prev,
              [screen.id]: {
                ...cur,
                status: "none",
                stale: false,
                appScreen: "",
                appState: null,
                components: [],
              },
            };
          });
        }, 3600),
      );
    },
    [],
  );

  // Accept bridge replies only from a known embed iframe's own window,
  // with matching type/protocol — never by event.origin string alone, so
  // an opaque-origin embed (origin "null") still counts (v12). Registered
  // in a layout effect so it is listening before any embed iframe loads.
  // Unsolicited resends (requestId null on screen change / resize)
  // refresh the list in place. v17 records every message event BEFORE
  // that matching (count, last origin/type, source match, discard
  // reason) for the folded 診断 text; the matching itself is unchanged.
  useLayoutEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as
        | {
            type?: unknown;
            protocol?: unknown;
            requestId?: unknown;
            app?: { name?: unknown; version?: unknown; screen?: unknown; url?: unknown };
            viewport?: { width?: unknown; height?: unknown };
            scroll?: { x?: unknown; y?: unknown };
            components?: unknown;
            // v23 state (components reply and navigated answer).
            state?: unknown;
            // v22 navigated answer.
            ok?: unknown;
            screen?: unknown;
          }
        | null;
      // v17 raw record, before any matching drops the message. The
      // source is checked against every known embed iframe here (the
      // same set the matching below accepts) and the matched screen
      // id is kept, so 診断 can say whether it was THIS screen's
      // iframe or another screen's. Reason order is type, protocol,
      // source: an unrelated message reads as type不一致, a bridge-
      // shaped one with a wrong protocol as protocol不一致.
      let screenId: string | null = null;
      for (const [id, iframe] of iframeRefs.current) {
        if (iframe.contentWindow && e.source === iframe.contentWindow) {
          screenId = id;
          break;
        }
      }
      const rawType =
        data && typeof data === "object" && typeof data.type === "string"
          ? data.type.slice(0, 120)
          : null;
      const discardReason: BridgeRawDiag["discardReason"] =
        rawType !== "mockup-lite:components" &&
        rawType !== "mockup-lite:ready" &&
        rawType !== "mockup-lite:navigated"
          ? "type不一致"
          : !data || typeof data !== "object" || data.protocol !== 1
            ? "protocol不一致"
            : !screenId
              ? "source不一致"
              : "";
      bridgeRawDiagRef.current = {
        count: bridgeRawDiagRef.current.count + 1,
        origin: e.origin,
        type: rawType,
        sourceScreenId: screenId,
        discardReason,
      };
      if (bridgeDiagOpenRef.current) setBridgeRawDiag({ ...bridgeRawDiagRef.current });
      if (discardReason) return;
      setLastBridgeOrigin((prev) => (prev === e.origin ? prev : e.origin));
      // Unreachable when discardReason is empty; keeps the types narrow.
      if (!data || typeof data !== "object" || !screenId) return;
      const sid = screenId;
      const str = (v: unknown) => (typeof v === "string" ? v : "");
      if (data.type === "mockup-lite:navigated") {
        // v22 場所を見る answer: only the pending request's own answer
        // counts (source already matched above). ok + the target screen
        // (or no screen reported) shows the marks; anything else fails
        // without marks, so they never sit on the wrong screen.
        const pending = navigatePendingRef.current;
        if (!pending || pending.screenId !== sid || data.requestId !== pending.requestId) {
          return;
        }
        const answeredScreen = str(data.screen);
        const answeredState = parseAppState(data.state);
        const onScreen = !answeredScreen || answeredScreen === pending.appScreen;
        // v23: the state counts as restored only when the answer's
        // state matches the saved one. An app that ignores state (no
        // state in the answer, or a different one) or answers ok:false
        // while on the right screen still shows the marks, labelled
        // as state-not-restored — never a silent pretence.
        const stateWanted = appStateNeedsRestore(pending.appState);
        const stateRestored =
          !stateWanted || (answeredState !== null && sameAppState(answeredState, pending.appState));
        if ((data.ok === true && onScreen) || (onScreen && answeredScreen && stateWanted && !stateRestored)) {
          const { feedbackId, appScreen, appState } = pending;
          clearNavigatePending();
          setPlaceView((prev) =>
            prev && prev.feedbackId === feedbackId
              ? {
                  ...prev,
                  status: "shown",
                  message: stateRestored
                    ? `場所を表示中: ${screenStateLabel(appScreen, appState)}`
                    : `画面は戻せたが、状態（${stateLabel(appState)}）までは戻せなかった。印はその状態の場所。`,
                }
              : prev,
          );
          // Re-confirm the current screen / component list now that the
          // embed moved (今 display, pins and red lines follow).
          const screen = docRef.current.screens.find((s) => s.id === sid);
          if (screen) requestBridgeComponents(screen, { invalidate: true });
        } else {
          failNavigate(pending.feedbackId, "その画面へ移動できなかった");
        }
        return;
      }
      if (data.type === "mockup-lite:ready") {
        // v19: ready means a fresh document (first load, or the user
        // operated the embed to a page that loaded anew) — the old
        // component list belongs to the previous document, so discard
        // it and re-request in every mode, not only 部品選択. The last
        // screen name stays for display until the reply lands.
        setBridge((prev) => {
          const cur = prev[sid] ?? emptyBridge;
          return {
            ...prev,
            [sid]: {
              ...cur,
              readySeen: true,
              lastEventOrigin: e.origin,
              status: "waiting",
              stale: true,
              components: [],
              appName: str(data.app?.name) || cur.appName,
              appVersion: str(data.app?.version) || cur.appVersion,
            },
          };
        });
        const screen = docRef.current.screens.find((s) => s.id === sid);
        if (screen) requestBridgeComponents(screen, { invalidate: true });
        // v22: a queued 場所を見る navigate goes out once the app is up.
        flushNavigate(sid);
        return;
      }
      // v12: the "*" retry can deliver the same reply twice; apply each
      // requestId once. Unsolicited resends (requestId null) always apply.
      if (typeof data.requestId === "string" && data.requestId) {
        if (bridgeHandledReqRef.current.has(data.requestId)) return;
        if (bridgeHandledReqRef.current.size > 200) bridgeHandledReqRef.current.clear();
        bridgeHandledReqRef.current.add(data.requestId);
      }
      // v24: an unsolicited resend (requestId null — apps resend on
      // scroll/resize/DOM change, debounced ~400ms) that reports the
      // same screen + state while operating/red-lining is dropped
      // before parsing the component list: rects/scroll are re-asked
      // at the next mode switch / 部品選択 entry anyway, and applying
      // it re-rendered the whole editor after every scroll. A screen
      // or state change still applies immediately (red lines/pins
      // follow), as does every explicit reply and everything in
      // 部品選択.
      if (!(typeof data.requestId === "string" && data.requestId)) {
        const prevKnown = bridgeRef.current[sid] ?? emptyBridge;
        if (
          embedModeRef.current !== "select" &&
          prevKnown.status === "ready" &&
          !prevKnown.stale &&
          prevKnown.appScreen === str(data.app?.screen) &&
          sameAppState(prevKnown.appState, parseAppState(data.state))
        ) {
          return;
        }
      }
      const rawComps = Array.isArray(data.components) ? data.components : [];
      const components: BridgeComp[] = rawComps
        .filter(
          (c): c is BridgeComp =>
            !!c &&
            typeof c === "object" &&
            typeof (c as BridgeComp).id === "string" &&
            typeof (c as BridgeComp).name === "string" &&
            typeof (c as BridgeComp).rect?.x === "number" &&
            typeof (c as BridgeComp).rect?.y === "number" &&
            typeof (c as BridgeComp).rect?.width === "number" &&
            typeof (c as BridgeComp).rect?.height === "number",
        )
        .map((c) => {
          const raw = c as BridgeComp & {
            style?: Record<string, unknown>;
          };
          const optStr = (v: unknown, max: number) =>
            typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;
          // v28 source line/column: a finite number, or a numeric
          // string; anything else (or negative) = not reported.
          const optPosInt = (v: unknown) => {
            const n =
              typeof v === "number"
                ? v
                : typeof v === "string" && /^\d+$/.test(v.trim())
                  ? Number(v.trim())
                  : NaN;
            return Number.isFinite(n) && n >= 0
              ? Math.min(1000000, Math.round(n))
              : undefined;
          };
          const styleVal = (v: unknown, px: boolean) => {
            if (typeof v === "number" && Number.isFinite(v)) return px ? `${v}px` : String(v);
            if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
            return undefined;
          };
          const st = raw.style && typeof raw.style === "object" ? raw.style : undefined;
          const style: BridgeStyle | undefined = st
            ? {
                fontSize: styleVal(st.fontSize, true),
                padding: styleVal(st.padding, true),
                color: styleVal(st.color, false),
                backgroundColor: styleVal(st.backgroundColor, false),
              }
            : undefined;
          const rawLayout =
            raw.layout && typeof raw.layout === "object"
              ? (raw.layout as unknown as Record<string, unknown>)
              : undefined;
          const layout: BridgeLayout | undefined = rawLayout
            ? {
                parentDisplay: optStr(rawLayout.parentDisplay, 64) ?? "",
                parentFlexDirection: optStr(rawLayout.parentFlexDirection, 64) ?? "",
                parentJustify: optStr(rawLayout.parentJustify, 64) ?? "",
                parentAlign: optStr(rawLayout.parentAlign, 64) ?? "",
                parentGap: optStr(rawLayout.parentGap, 64) ?? "",
                parentPosition: optStr(rawLayout.parentPosition, 64) ?? "",
                prevSiblingId: optStr(rawLayout.prevSiblingId, 200) ?? "",
                prevSiblingName: optStr(rawLayout.prevSiblingName, 300) ?? "",
                nextSiblingId: optStr(rawLayout.nextSiblingId, 200) ?? "",
                nextSiblingName: optStr(rawLayout.nextSiblingName, 300) ?? "",
              }
            : undefined;
          const cssVars = Array.isArray(raw.cssVars)
            ? raw.cssVars
                .filter(
                  (v): v is { name: string; value: string } =>
                    !!v && typeof v === "object" &&
                    typeof (v as { name?: unknown }).name === "string" &&
                    typeof (v as { value?: unknown }).value === "string",
                )
                .slice(0, 24)
                .map((v) => ({ name: v.name.slice(0, 120), value: v.value.slice(0, 300) }))
            : undefined;
          return {
            id: c.id.slice(0, 200),
            name: c.name.slice(0, 300),
            role: typeof c.role === "string" ? c.role.slice(0, 64) : "",
            rect: c.rect,
            selector: optStr(raw.selector, 500),
            componentName: optStr(raw.componentName, 200),
            sourceFile: optStr(raw.sourceFile, 500),
            sourcePath: optStr(raw.sourcePath, 1000),
            sourceLine: optPosInt(raw.sourceLine),
            sourceColumn: optPosInt(raw.sourceColumn),
            style:
              style && Object.values(style).some(Boolean) ? style : undefined,
            layout: layout && Object.values(layout).some(Boolean) ? layout : undefined,
            className: optStr(raw.className, 1000),
            cssVars: cssVars && cssVars.length ? cssVars : undefined,
            selectorCount:
              typeof raw.selectorCount === "number" && Number.isFinite(raw.selectorCount)
                ? Math.max(0, Math.round(raw.selectorCount))
                : undefined,
          };
        });
      const info: BridgeInfo = {
        status: "ready",
        readySeen: true,
        appName: str(data.app?.name),
        appVersion: str(data.app?.version),
        appScreen: str(data.app?.screen),
        appState: parseAppState(data.state),
        appUrl: str(data.app?.url),
        viewportW: typeof data.viewport?.width === "number" ? data.viewport.width : 0,
        viewportH: typeof data.viewport?.height === "number" ? data.viewport.height : 0,
        scrollX: typeof data.scroll?.x === "number" ? data.scroll.x : null,
        scrollY: typeof data.scroll?.y === "number" ? data.scroll.y : null,
        stale: false,
        components,
        lastEventOrigin: e.origin,
      };
      const prevInfo = bridgeRef.current[sid] ?? emptyBridge;
      // v19: an unsolicited resend (or a confirmation reply) that
      // changed nothing would otherwise re-render the whole editor.
      // An identical fresh reply is dropped whole.
      if (
        prevInfo.status === "ready" &&
        !prevInfo.stale &&
        prevInfo.appName === info.appName &&
        prevInfo.appVersion === info.appVersion &&
        prevInfo.appScreen === info.appScreen &&
        JSON.stringify(prevInfo.appState) === JSON.stringify(info.appState) &&
        prevInfo.appUrl === info.appUrl &&
        prevInfo.viewportW === info.viewportW &&
        prevInfo.viewportH === info.viewportH &&
        prevInfo.scrollX === info.scrollX &&
        prevInfo.scrollY === info.scrollY &&
        prevInfo.lastEventOrigin === info.lastEventOrigin &&
        JSON.stringify(prevInfo.components) === JSON.stringify(components)
      ) {
        return;
      }
      setBridge((prev) => ({ ...prev, [sid]: info }));
      // v19: the app moved to another screen — strokes recorded on the
      // old one hide now, so drop them from the selection too (their
      // boxes / drag bbox must not linger invisibly).
      if (
        (prevInfo.appScreen && info.appScreen && prevInfo.appScreen !== info.appScreen) ||
        (prevInfo.appState && info.appState && !sameAppState(prevInfo.appState, info.appState))
      ) {
        const screenNow = docRef.current.screens.find((s) => s.id === sid);
        if (screenNow) {
          setSelectedStrokeIds((ids) =>
            ids.filter((strokeId) => {
              const st = screenNow.strokes.find((x) => x.id === strokeId);
              return !st || strokeOnAppScreen(st, info.appScreen, info.appState);
            }),
          );
        }
      }
      // Keep a picked control's origin in sync if the app resends —
      // but only while it is still the same app screen the control was
      // picked on. After a screen change the composed instruction
      // stays as the previous screen's instruction (its appScreen is
      // already recorded on the comp); it must not be rewritten to
      // the new screen just because a same-id control exists there.
      const draft = moveDraftRef.current;
      if (draft && draft.screenId === sid && draft.source === "bridge" && draft.comp) {
        const screen = docRef.current.screens.find((s) => s.id === sid);
        const fresh = components.find((c) => c.id === draft.comp?.id);
        const sameAppScreen =
          (!info.appScreen || !draft.comp.appScreen || info.appScreen === draft.comp.appScreen) &&
          (!info.appState || !draft.comp.appState || sameAppState(info.appState, draft.comp.appState));
        if (screen && fresh && sameAppScreen) {
          setMoveDraft({
            ...draft,
            comp: {
              ...draft.comp,
              name: fresh.name,
              role: fresh.role,
              appName: info.appName || draft.comp.appName,
              appVersion: info.appVersion || draft.comp.appVersion,
              appScreen: info.appScreen || draft.comp.appScreen,
              appState: info.appState ?? draft.comp.appState ?? null,
              appUrl: info.appUrl || draft.comp.appUrl,
              selector: fresh.selector ?? draft.comp.selector,
              componentName: fresh.componentName ?? draft.comp.componentName,
              sourceFile: fresh.sourceFile ?? draft.comp.sourceFile,
              sourcePath: fresh.sourcePath ?? draft.comp.sourcePath,
              sourceLine: fresh.sourceLine ?? draft.comp.sourceLine,
              sourceColumn: fresh.sourceColumn ?? draft.comp.sourceColumn,
              style: fresh.style ?? draft.comp.style,
              layout: fresh.layout ?? draft.comp.layout,
              className: fresh.className ?? draft.comp.className,
              cssVars: fresh.cssVars ?? draft.comp.cssVars,
              selectorCount: fresh.selectorCount ?? draft.comp.selectorCount,
            },
            origin: bridgeRectInFrame(screen, info, fresh),
          });
        } else if (!sameAppScreen && draft.addingMore && draft.stage === "pick") {
          // Picking one more member, but the app is on another screen
          // now: members from two screens must not mix into one move.
          setMoveDraft({ ...draft, stage: "dest", addingMore: false });
          setMoveNotice(
            `画面が「${screenStateLabel(info.appScreen, info.appState)}」に変わった。追加選択はやめて、移動先の指定に戻した。`,
          );
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [requestBridgeComponents, setMoveDraft, clearNavigatePending, failNavigate, flushNavigate]);

  // Mode switch: entering 部品選択 asks for the component list and starts a
  // pick draft; leaving it cancels an unfinished bridge draft.
  function setEmbedMode(mode: "operate" | "annotate" | "select") {
    setEmbedModeState(mode);
    embedModeRef.current = mode;
    if (mode === "select") {
      // v7: picking disables the pen; drop any half-drawn stroke.
      setDraft(null);
      if (gestureRef.current?.kind === "draw" || gestureRef.current?.kind === "erase") {
        gestureRef.current = null;
      }
      const screen = activeScreen;
      if (screen && bgKindOf(screen) === "url") {
        setPinMode(false);
        clearSelection();
        clearHoverFrame();
        setMoveNotice("");
        setMoveDraft({
          screenId: screen.id,
          source: "bridge",
          stage: "pick",
          comp: null,
          origin: null,
          dest: null,
          label: "",
          fromSelect: true,
        });
        setMoveComment("");
        // v19: discard the previous screen's list and re-request, so
        // only the screen now showing is pickable.
        requestBridgeComponents(screen, { invalidate: true });
      }
    } else {
      if (moveDraftRef.current?.source === "bridge" || moveDraftRef.current?.fromSelect) {
        setActiveBox(null);
        setMoveDraft(null);
        setBoxDraftRect(null);
        clearHoverFrame();
        setMoveNotice("");
      }
      // v19: entering 操作 / 赤入れ also re-confirms which app screen
      // is showing (the user may have operated elsewhere since the
      // last reply), so pins and red lines record the right screen.
      const screen = activeScreen;
      if (screen && bgKindOf(screen) === "url") requestBridgeComponents(screen);
    }
  }

  // v24: NO periodic screen/state confirmation while operating. The
  // v19 poll re-requested the component list every 2.5s; each request
  // made the embedded app rescan its controls and each non-identical
  // reply (any scroll movement) re-rendered the whole editor — the
  // main heaviness. Confirmation now happens only at discrete
  // moments: mode switch / entering 部品選択 (setEmbedMode), a ready
  // announce, an unsolicited resend from the app on its own screen
  // change, 場所を見る, restart/verify — and once here when the
  // active frame changes to a screen whose app is already known to
  // answer, so pins/red lines on that frame record its current
  // screen. While the user simply operates the embed, nothing is
  // asked and nothing re-renders.
  const activeBridgeKnown = activeScreen
    ? Boolean(bridge[activeScreen.id]?.readySeen || bridge[activeScreen.id]?.status === "ready")
    : false;
  const confirmedActiveRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || !activeScreenId || embedMode === "select" || !activeBridgeKnown) return;
    if (confirmedActiveRef.current === activeScreenId) return;
    confirmedActiveRef.current = activeScreenId;
    const screen = docRef.current.screens.find((s) => s.id === activeScreenId);
    if (screen && bgKindOf(screen) === "url") requestBridgeComponents(screen);
  }, [loaded, activeScreenId, embedMode, activeBridgeKnown, requestBridgeComponents]);

  // Hand-boxing fallback: screenshot screens, and URL screens whose app
  // has no bridge. Same move-instruction shape as a bridge pick.
  function startBoxed(screen: Screen) {
    // v7: hand-boxing is picking too — pen stops.
    setDraft(null);
    if (gestureRef.current?.kind === "draw" || gestureRef.current?.kind === "erase") {
      gestureRef.current = null;
    }
    setPinMode(false);
    clearSelection();
    setPanelOpen(false);
    setMoveNotice("");
    setMoveDraft({
      screenId: screen.id,
      source: "boxed",
      stage: "origin",
      comp: null,
      origin: null,
      dest: null,
      label: "",
      fromSelect: embedModeRef.current === "select",
    });
    setMoveComment("");
  }
  function restartMove() {
    const draft = moveDraftRef.current;
    if (!draft) return;
    setActiveBox(null);
    setBoxDraftRect(null);
    setMoveNotice("");
    clearHoverFrame();
    if (draft.source === "bridge") {
      setMoveDraft({ ...draft, stage: "pick", comp: null, origin: null, dest: null, members: undefined, addingMore: false, groupId: undefined, styleDraft: undefined });
      const screen = docRef.current.screens.find((s) => s.id === draft.screenId);
      if (screen) requestBridgeComponents(screen, { invalidate: true });
    } else {
      setMoveDraft({ ...draft, stage: "origin", origin: null, dest: null, members: undefined, addingMore: false, groupId: undefined, styleDraft: undefined });
    }
  }
  function cancelMove() {
    setActiveBox(null);
    setMoveDraft(null);
    setBoxDraftRect(null);
    setMoveComment("");
    setMoveNotice("");
    clearHoverFrame();
    setDragVisual(null);
  }
  // Group move: pick/box one more existing control to move together.
  function addAnotherMember() {
    const draft = moveDraftRef.current;
    if (!draft || !draft.origin) return;
    setMoveNotice("");
    setMoveDraft({
      ...draft,
      stage: draft.source === "bridge" ? "pick" : "origin",
      dest: null,
      addingMore: true,
      groupId: draft.groupId ?? uid(),
    });
  }

  const feedbackList: Feedback[] = useMemo(() => query.data?.feedback ?? [], [query.data]);
  const activeFeedback = feedbackList.filter((f) => f.status !== "done");
  const doneFeedback = feedbackList.filter((f) => f.status === "done");

  const invalidateProject = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["project", id] });
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
    void queryClient.invalidateQueries({ queryKey: ["feedback"] });
  }, [queryClient, id]);

  // ---- coordinate conversion: the one place canvas <-> screen happens.
  // The canvas rect is cached (refreshed on pointerdown / resize) so a
  // drag never reads layout per move (v10).
  const refreshCanvasRect = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    canvasRectRef.current = rect ? { left: rect.left, top: rect.top } : null;
    return canvasRectRef.current;
  }, []);
  const toCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = canvasRectRef.current ?? refreshCanvasRect();
      const v = viewRef.current;
      return {
        x: (clientX - (rect?.left ?? 0) - v.tx) / v.scale,
        y: (clientY - (rect?.top ?? 0) - v.ty) / v.scale,
      };
    },
    [refreshCanvasRect],
  );
  const screenAt = useCallback((p: { x: number; y: number }): Screen | null => {
    const screens = docRef.current.screens;
    for (let i = screens.length - 1; i >= 0; i--) {
      const s = screens[i];
      if (!s) continue;
      const f = frameOf(s);
      if (p.x >= s.x && p.x <= s.x + f.w && p.y >= s.y && p.y <= s.y + f.h) return s;
    }
    return null;
  }, []);
  const headerAt = useCallback((p: { x: number; y: number }): Screen | null => {
    const screens = docRef.current.screens;
    for (let i = screens.length - 1; i >= 0; i--) {
      const s = screens[i];
      if (!s) continue;
      const f = frameOf(s);
      if (p.x >= s.x && p.x <= s.x + f.w && p.y >= s.y - 48 && p.y < s.y) return s;
    }
    return null;
  }, []);
  const compAt = useCallback((screen: Screen, p: { x: number; y: number }): Comp | null => {
    const lx = p.x - screen.x;
    const ly = p.y - screen.y;
    const sorted = [...screen.components].sort((a, b) => b.z - a.z);
    for (const c of sorted) {
      if (lx >= c.x && lx <= c.x + c.w && ly >= c.y && ly <= c.y + c.h) return c;
    }
    return null;
  }, []);

  // ---- v8 selection / snap / group / clipboard / library helpers
  function clearSelection() {
    setSelectedCompId(null);
    setSelectedCompIds([]);
    setSelectedStrokeIds([]);
  }
  function selectObjects(screen: Screen, compIds: string[], strokeIds: string[]) {
    setActiveScreenId(screen.id);
    setSelectedCompIds(compIds);
    setSelectedStrokeIds(strokeIds);
    setSelectedCompId(compIds[compIds.length - 1] ?? null);
  }
  // Selecting a grouped component selects the whole group (strokes too;
  // v19: only strokes visible on the current app screen).
  function selectCompWithGroup(screen: Screen, comp: Comp) {
    if (comp.groupId) {
      const appScreen = bridgeRef.current[screen.id]?.appScreen ?? "";
      const appState = bridgeRef.current[screen.id]?.appState ?? null;
      selectObjects(
        screen,
        screen.components.filter((c) => c.groupId === comp.groupId).map((c) => c.id),
        screen.strokes
          .filter((st) => st.groupId === comp.groupId && strokeOnAppScreen(st, appScreen, appState))
          .map((st) => st.id),
      );
      setSelectedCompId(comp.id);
    } else {
      selectObjects(screen, [comp.id], []);
    }
  }
  const selectionCount = selectedCompIds.length + selectedStrokeIds.length;
  const selectedGroupId = (() => {
    if (!activeScreen || selectedCompIds.length === 0) return null;
    const groups = new Set(
      activeScreen.components
        .filter((c) => selectedCompIds.includes(c.id))
        .map((c) => c.groupId ?? ""),
    );
    const only = [...groups][0];
    return groups.size === 1 && only ? only : null;
  })();

  // Snap a moving rect to frame edges/centre and other components'
  // edges/centres (extraRects: bridge controls, for existing-control
  // drags). v18: the candidate list is built ONCE per drag into a
  // sorted index (the moving rect's size never changes mid-drag) and
  // each move binary-searches it — the old shape rebuilt ~10 candidate
  // objects per other rect (plus re-mapped every bridge rect) on every
  // pointermove frame. The tolerance is ~12 screen px so the snap
  // catches without feeling sticky.
  function buildSnapIndex(
    screen: Screen,
    rect: Rect,
    excludeIds: Set<string>,
    extraRects: Rect[] = [],
  ): SnapIndex {
    const f = frameOf(screen);
    const tol = Math.min(28, Math.max(6, 12 / viewRef.current.scale));
    const xCands: SnapCand[] = [
      { at: 0, guide: 0 },
      { at: f.w - rect.w, guide: f.w },
      { at: (f.w - rect.w) / 2, guide: f.w / 2 },
    ];
    const yCands: SnapCand[] = [
      { at: 0, guide: 0 },
      { at: f.h - rect.h, guide: f.h },
      { at: (f.h - rect.h) / 2, guide: f.h / 2 },
    ];
    for (const o of screen.components) {
      if (excludeIds.has(o.id)) continue;
      xCands.push(
        { at: o.x, guide: o.x },
        { at: o.x + o.w - rect.w, guide: o.x + o.w },
        { at: o.x + o.w, guide: o.x + o.w },
        { at: o.x - rect.w, guide: o.x },
        { at: o.x + o.w / 2 - rect.w / 2, guide: o.x + o.w / 2 },
      );
      yCands.push(
        { at: o.y, guide: o.y },
        { at: o.y + o.h - rect.h, guide: o.y + o.h },
        { at: o.y + o.h, guide: o.y + o.h },
        { at: o.y - rect.h, guide: o.y },
        { at: o.y + o.h / 2 - rect.h / 2, guide: o.y + o.h / 2 },
      );
    }
    for (const o of extraRects) {
      xCands.push(
        { at: o.x, guide: o.x },
        { at: o.x + o.w - rect.w, guide: o.x + o.w },
        { at: o.x + o.w, guide: o.x + o.w },
        { at: o.x - rect.w, guide: o.x },
        { at: o.x + o.w / 2 - rect.w / 2, guide: o.x + o.w / 2 },
      );
      yCands.push(
        { at: o.y, guide: o.y },
        { at: o.y + o.h - rect.h, guide: o.y + o.h },
        { at: o.y + o.h, guide: o.y + o.h },
        { at: o.y - rect.h, guide: o.y },
        { at: o.y + o.h / 2 - rect.h / 2, guide: o.y + o.h / 2 },
      );
    }
    const finish = (cands: SnapCand[]): SnapCand[] => {
      cands.sort((a, b) => a.at - b.at);
      // One candidate per position (first guide wins, as before).
      return cands.filter((c, i) => i === 0 || c.at !== cands[i - 1]?.at);
    };
    return { x: finish(xCands), y: finish(yCands), tol };
  }
  // Nearest candidate within tolerance, by binary search. No allocation
  // beyond the small result object.
  function snapAxis(cands: SnapCand[], pos: number, tol: number): SnapCand | null {
    let lo = 0;
    let hi = cands.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cands[mid]?.at ?? 0) < pos) lo = mid + 1;
      else hi = mid;
    }
    let best: SnapCand | null = null;
    let bestD = tol + 1;
    for (const c of [cands[lo - 1], cands[lo]]) {
      if (!c) continue;
      const d = Math.abs(c.at - pos);
      if (d <= tol && d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }
  // Snap `rect` for this drag. v24: called once, on release — the
  // index build (exclude set + bridge rects) never runs per move.
  function snapFor(
    gesture: DragCommon,
    screen: Screen,
    rect: Rect,
    build: () => { excludeIds: Set<string>; extraRects?: Rect[] },
  ): { rect: Rect; v: number | null; h: number | null } {
    if (!gesture.snapIndex) {
      const { excludeIds, extraRects } = build();
      gesture.snapIndex = buildSnapIndex(screen, rect, excludeIds, extraRects ?? []);
    }
    const index = gesture.snapIndex;
    const cx = snapAxis(index.x, rect.x, index.tol);
    const cy = snapAxis(index.y, rect.y, index.tol);
    return {
      rect: {
        ...rect,
        x: cx ? Math.round(cx.at) : rect.x,
        y: cy ? Math.round(cy.at) : rect.y,
      },
      v: cx ? cx.guide : null,
      h: cy ? cy.guide : null,
    };
  }

  function groupSelection() {
    if (!activeScreen || selectionCount < 2) return;
    const gid = uid();
    const label = `${selectionCount}つの部品`;
    updateScreen(
      activeScreen.id,
      (sc) => ({
        ...sc,
        components: sc.components.map((c) =>
          selectedCompIds.includes(c.id) ? { ...c, groupId: gid, groupLabel: label } : c,
        ),
        strokes: sc.strokes.map((st) =>
          selectedStrokeIds.includes(st.id) ? { ...st, groupId: gid } : st,
        ),
      }),
      true,
    );
    setNotice(`${selectionCount}件をグループ化した。まとめて動かせる。`);
  }
  function ungroupSelection() {
    if (!activeScreen || !selectedGroupId) return;
    updateScreen(
      activeScreen.id,
      (sc) => ({
        ...sc,
        components: sc.components.map((c) =>
          c.groupId === selectedGroupId ? { ...c, groupId: undefined, groupLabel: undefined } : c,
        ),
        strokes: sc.strokes.map((st) =>
          st.groupId === selectedGroupId ? { ...st, groupId: undefined } : st,
        ),
      }),
      true,
    );
    setNotice("グループを解除した。");
  }
  function deleteSelection() {
    if (!activeScreen || selectionCount === 0) return;
    updateScreen(
      activeScreen.id,
      (sc) => ({
        ...sc,
        components: sc.components
          .filter((c) => !selectedCompIds.includes(c.id))
          .map((c) =>
            c.linkedCompId && selectedCompIds.includes(c.linkedCompId)
              ? { ...c, linkedCompId: null }
              : c,
          ),
        strokes: sc.strokes.filter((st) => !selectedStrokeIds.includes(st.id)),
      }),
      true,
    );
    clearSelection();
  }
  function duplicateSelection() {
    if (!activeScreen || selectionCount === 0) return;
    const f = frameOf(activeScreen);
    const gid = selectionCount > 1 ? uid() : undefined;
    const maxZ = Math.max(0, ...activeScreen.components.map((c) => c.z));
    const newComps: Comp[] = [];
    const newStrokes: Stroke[] = [];
    activeScreen.components
      .filter((c) => selectedCompIds.includes(c.id))
      .forEach((c, i) => {
        newComps.push({
          ...c,
          id: uid(),
          x: Math.min(f.w - c.w, c.x + 24),
          y: Math.min(f.h - c.h, c.y + 24),
          z: maxZ + 1 + i,
          locked: false,
          groupId: gid ?? c.groupId,
          linkedCompId: null,
        });
      });
    for (const st of activeScreen.strokes.filter((x) => selectedStrokeIds.includes(x.id))) {
      newStrokes.push({
        ...st,
        id: uid(),
        groupId: gid ?? st.groupId,
        // v19: the copy belongs to the screen now showing.
        appScreen: freshAppScreen(bridgeRef.current[activeScreen.id]) || st.appScreen,
        appState: freshAppState(bridgeRef.current[activeScreen.id]) ?? st.appState ?? null,
        points: st.points.map((pt) => ({ x: pt.x + 24, y: pt.y + 24 })),
      });
    }
    updateScreen(
      activeScreen.id,
      (sc) => ({
        ...sc,
        components: [...sc.components, ...newComps],
        strokes: [...sc.strokes, ...newStrokes],
      }),
      true,
    );
    selectObjects(
      activeScreen,
      newComps.map((c) => c.id),
      newStrokes.map((st) => st.id),
    );
  }
  function copySelection() {
    if (!activeScreen || selectionCount === 0) return;
    const comps = activeScreen.components.filter((c) => selectedCompIds.includes(c.id));
    const strokes = activeScreen.strokes.filter((st) => selectedStrokeIds.includes(st.id));
    const bbox = unionRect([...comps, ...strokes.map(strokeRect)]);
    if (!bbox) return;
    const f = frameOf(activeScreen);
    setClipboard({
      kind: "objects",
      comps,
      strokes,
      bbox,
      frameW: f.w,
      frameH: f.h,
      label:
        selectionCount > 1
          ? `${selectionCount}件`
          : comps[0]
            ? compLabel(comps[0])
            : "手描き線1件",
    });
    setNotice("コピーした。別の画面枠で「部品」メニューから貼り付けられる。");
  }
  function copyMoveDraft() {
    const draft = moveDraftRef.current;
    if (!draft || draft.stage !== "done") return;
    const screen = docRef.current.screens.find((sc) => sc.id === draft.screenId);
    if (!screen) return;
    const f = frameOf(screen);
    const members = moveMembers(draft);
    setClipboard({
      kind: "move",
      draft: { ...draft },
      frameW: f.w,
      frameH: f.h,
      label:
        members.length > 1
          ? `${members.length}つの部品の移動指示`
          : `「${draft.comp?.name || draft.label.trim()}」の移動指示`,
    });
    setMoveNotice("コピーした。別の画面枠で「部品」メニューから貼り付けられる。");
  }
  function pasteClipboard() {
    if (!clipboard || !activeScreen) return;
    const screen = activeScreen;
    const f = frameOf(screen);
    const sx = f.w / clipboard.frameW;
    const sy = f.h / clipboard.frameH;
    if (clipboard.kind === "move") {
      const scaleRect = (r: Rect | null): Rect | null =>
        r
          ? {
              x: Math.round(r.x * sx),
              y: Math.round(r.y * sy),
              w: Math.max(16, Math.round(r.w * sx)),
              h: Math.max(14, Math.round(r.h * sy)),
            }
          : null;
      const d = clipboard.draft;
      if (bgKindOf(screen) === "url" && embedMode === "operate") setEmbedMode("annotate");
      setMoveDraft({
        ...d,
        screenId: screen.id,
        stage: "done",
        origin: scaleRect(d.origin),
        dest: scaleRect(d.dest),
        members: d.members?.map((m) => ({ ...m, origin: scaleRect(m.origin) ?? m.origin })),
        fromSelect: false,
      });
      setActiveBox("dest");
      setMoveNotice(`移動指示を「${screen.name}」に貼り付けた。枠は調整できる。`);
      return;
    }
    const sizeScale = Math.min(sx, sy);
    const gid = clipboard.comps.length + clipboard.strokes.length > 1 ? uid() : undefined;
    const maxZ = Math.max(0, ...screen.components.map((c) => c.z));
    const newComps: Comp[] = clipboard.comps.map((c, i) => {
      const w = Math.max(24, Math.min(f.w, Math.round(c.w * sizeScale)));
      const h = Math.max(20, Math.min(f.h, Math.round(c.h * sizeScale)));
      return {
        ...c,
        id: uid(),
        x: Math.round(Math.min(f.w - w, Math.max(0, (c.x / clipboard.frameW) * f.w))),
        y: Math.round(Math.min(f.h - h, Math.max(0, (c.y / clipboard.frameH) * f.h))),
        w,
        h,
        z: maxZ + 1 + i,
        locked: false,
        groupId: gid ?? c.groupId,
        linkedCompId: null,
        targetScreenId: null,
      };
    });
    const newStrokes: Stroke[] = clipboard.strokes.map((st) => ({
      ...st,
      id: uid(),
      groupId: gid ?? st.groupId,
      // v19: pasted lines belong to the target frame's current app
      // screen (unknown = frame-attached, never the source screen,
      // which would hide them here immediately).
      appScreen: freshAppScreen(bridgeRef.current[screen.id]) || undefined,
      appState: freshAppState(bridgeRef.current[screen.id]),
      points: st.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })),
    }));
    updateScreen(
      screen.id,
      (sc) => ({
        ...sc,
        components: [...sc.components, ...newComps],
        strokes: [...sc.strokes, ...newStrokes],
      }),
      true,
    );
    selectObjects(
      screen,
      newComps.map((c) => c.id),
      newStrokes.map((st) => st.id),
    );
    if (bgKindOf(screen) === "url" && embedMode === "operate") setEmbedMode("annotate");
    setNotice(`「${screen.name}」に貼り付けた。`);
  }

  async function savePartToLibrary(part: {
    name: string;
    appName: string;
    kind: "placed" | "bridge" | "boxed";
    compType: string;
    text: string;
    color: string;
    w: number;
    h: number;
    componentId: string;
    role: string;
  }) {
    try {
      await api.saveSavedPart(part);
      void queryClient.invalidateQueries({ queryKey: ["savedParts"] });
      const msg = `部品「${part.name}」を保存した。「部品」メニューから別の画面にも置ける。`;
      if (moveDraftRef.current) setMoveNotice(msg);
      else setNotice(msg);
    } catch (err) {
      const msg = `部品を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`;
      if (moveDraftRef.current) setMoveNotice(msg);
      else setNotice(msg);
    }
  }
  function placeSavedPart(part: (typeof savedParts)[number]) {
    if (!activeScreen) {
      setNotice("先に画面枠を追加してください。");
      return;
    }
    const screen = activeScreen;
    const f = frameOf(screen);
    const type = (COMP_DEFS.some((d) => d.type === part.compType)
      ? part.compType
      : "button") as CompType;
    const w = Math.max(24, Math.min(f.w - 16, part.w));
    const h = Math.max(20, Math.min(f.h - 16, part.h));
    const n = screen.components.length;
    const comp: Comp = {
      id: uid(),
      type,
      text: part.text || part.name,
      x: Math.max(8, Math.round((f.w - w) / 2) + (n % 4) * 14),
      y: Math.min(f.h - h - 8, 90 + (n % 6) * 44),
      w,
      h,
      z: Math.max(0, ...screen.components.map((c) => c.z)) + 1,
      targetScreenId: null,
      color: part.color || undefined,
      libraryName: part.name,
      libraryApp: part.appName,
      sourceComponentId: part.componentId || undefined,
      sourceRole: part.role || undefined,
    };
    updateScreen(screen.id, (sc) => ({ ...sc, components: [...sc.components, comp] }), true);
    selectObjects(screen, [comp.id], []);
    if (bgKindOf(screen) === "url" && embedMode === "operate") setEmbedMode("annotate");
    setNotice(`保存部品「${part.name}」を置いた。ドラッグで場所を決める。`);
  }

  // Bridge controls of a screen as neighbour rects (v14 distances).
  function bridgeNeighbors(screen: Screen): NeighborRect[] {
    const info = bridgeRef.current[screen.id] ?? emptyBridge;
    // v19: a stale list may be the previous screen's controls; never
    // measure distances / anchors against it.
    if (info.stale) return [];
    return info.components.map((c) => ({
      id: c.id,
      name: c.name,
      rect: bridgeRectInFrame(screen, info, c),
    }));
  }

  // Save the current multi-selection / group as one feedback instruction.
  async function saveSelectionFeedback() {
    if (!activeScreen || selectedCompIds.length === 0) return;
    const screen = activeScreen;
    const comps = screen.components.filter((c) => selectedCompIds.includes(c.id));
    const names = comps.map((c) => c.text.split("\n")[0]?.trim() || compLabel(c)).join("・");
    const bbox = unionRect(comps);
    const snap = bbox ? positionLabel(bbox, frameOf(screen)) : "";
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: appName || name,
        appUrl,
        assignee,
        screenId: screen.id,
        screenName: freshAppScreen(bridgeRef.current[screen.id])
          ? `${screen.name} / ${freshScreenStateLabel(bridgeRef.current[screen.id])}`
          : screen.name,
        screenUrl: bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : "",
        componentId: null,
        componentLabel:
          comps.length > 1 ? `${comps.length}つの部品（${names}）` : compLabel(comps[0] as Comp),
        pinX: null,
        pinY: null,
        pinFrameW: null,
        pinFrameH: null,
        placements: buildPlacements(screen, new Set(selectedCompIds), bridgeNeighbors(screen), bridgeRef.current[screen.id]),
        body:
          comps.length > 1
            ? `この${comps.length}つ（${names}）をまとめて移動してほしい。置いた位置${snap ? `（${snap}）` : ""}が移動先。`
            : `「${names}」を置いた位置${snap ? `（${snap}）` : ""}へ動かしてほしい。`,
      });
      setFeedbackTab("active");
      setNotice(`要望として保存した（担当 ${ASSIGNEE_LABEL[assignee]}）。`);
      invalidateProject();
    } catch (err) {
      setNotice(`要望を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- pointer handling: pen draws, touch/mouse pans and drags
  function eraseAt(screen: Screen, p: { x: number; y: number }, gesture: { recorded: boolean }) {
    const lx = p.x - screen.x;
    const ly = p.y - screen.y;
    // v19: only lines visible on the current app screen can be erased;
    // another screen's hidden lines are untouched.
    const appScreen = bridgeRef.current[screen.id]?.appScreen ?? "";
    const appState = bridgeRef.current[screen.id]?.appState ?? null;
    const kept = screen.strokes.filter((s) => {
      if (!strokeOnAppScreen(s, appScreen, appState)) return true;
      // v24: bounding-box reject first (cached) — scanning every point
      // of every stroke per coalesced eraser point was O(all points).
      const r = strokeRect(s);
      const reach = 22 + s.width;
      if (lx < r.x - reach || lx > r.x + r.w + reach || ly < r.y - reach || ly > r.y + r.h + reach) {
        return true;
      }
      return !s.points.some((pt) => Math.hypot(pt.x - lx, pt.y - ly) < reach);
    });
    if (kept.length === screen.strokes.length) return;
    if (!gesture.recorded) {
      pushHistory();
      gesture.recorded = true;
    }
    updateScreen(screen.id, (s) => ({ ...s, strokes: kept }));
  }

  // Which handle of an adjustable box a frame-local point grabs: corner /
  // edge-midpoint handles resize, inside moves. tol is frame px, capped
  // by the box's own size (v13): with a flat 30px tolerance the middle of
  // a button-sized origin box counted as its top/bottom edge handle, so
  // grabbing the picked control to carry it resized the box instead of
  // moving it. The centre third of the box always moves.
  function boxHandleAt(rect: Rect, pt: { x: number; y: number }, tol: number): BoxHandle | null {
    const tolX = Math.min(tol, rect.w / 3);
    const tolY = Math.min(tol, rect.h / 3);
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const handles: [BoxHandle, number, number][] = [
      ["nw", rect.x, rect.y],
      ["n", cx, rect.y],
      ["ne", rect.x + rect.w, rect.y],
      ["e", rect.x + rect.w, cy],
      ["se", rect.x + rect.w, rect.y + rect.h],
      ["s", cx, rect.y + rect.h],
      ["sw", rect.x, rect.y + rect.h],
      ["w", rect.x, cy],
    ];
    for (const [handle, hx, hy] of handles) {
      if (Math.abs(pt.x - hx) <= tolX && Math.abs(pt.y - hy) <= tolY) return handle;
    }
    if (pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h) {
      return "move";
    }
    return null;
  }
  function adjustedRect(
    start: Rect,
    handle: BoxHandle,
    dx: number,
    dy: number,
    f: { w: number; h: number },
  ): Rect {
    const minW = 24;
    const minH = 18;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    let x1 = start.x;
    let y1 = start.y;
    let x2 = start.x + start.w;
    let y2 = start.y + start.h;
    if (handle === "move") {
      x1 = clamp(start.x + dx, 0, f.w - start.w);
      y1 = clamp(start.y + dy, 0, f.h - start.h);
      x2 = x1 + start.w;
      y2 = y1 + start.h;
    } else {
      if (handle.includes("w")) x1 = clamp(start.x + dx, 0, x2 - minW);
      if (handle.includes("e")) x2 = clamp(x2 + dx, x1 + minW, f.w);
      if (handle.includes("n")) y1 = clamp(start.y + dy, 0, y2 - minH);
      if (handle.includes("s")) y2 = clamp(y2 + dy, y1 + minH, f.h);
    }
    return {
      x: Math.round(x1),
      y: Math.round(y1),
      w: Math.round(x2 - x1),
      h: Math.round(y2 - y1),
    };
  }

  // A tap inside the move draft's screen (frame-local point): in "pick"
  // stage it selects the smallest bridge component under the tap; in
  // "dest" stage it sets the destination (same size, centred on the tap).
  function pickMovePoint(screen: Screen, pt: { x: number; y: number }) {
    const draft = moveDraftRef.current;
    if (!draft || draft.screenId !== screen.id) return;
    const f = frameOf(screen);
    if (draft.stage === "pick") {
      const info = bridgeRef.current[screen.id] ?? emptyBridge;
      const hit = bridgeHitAt(screen, pt);
      if (!hit) {
        setMoveNotice(
          info.status === "ready"
            ? "その場所に部品はない。枠の部品をタップするか、ドラッグで囲む。"
            : "部品一覧を待っている。ドラッグで囲んでも選べる。",
        );
        return;
      }
      const pickedComp = {
        id: hit.c.id,
        name: hit.c.name,
        role: hit.c.role,
        appName: info.appName,
        appVersion: info.appVersion,
        appScreen: info.appScreen,
        appState: info.appState,
        appUrl: info.appUrl || (screen.embedUrl ?? ""),
        selector: hit.c.selector,
        componentName: hit.c.componentName,
        sourceFile: hit.c.sourceFile,
        sourcePath: hit.c.sourcePath,
        sourceLine: hit.c.sourceLine,
        sourceColumn: hit.c.sourceColumn,
        style: hit.c.style,
        layout: hit.c.layout,
        className: hit.c.className,
        cssVars: hit.c.cssVars,
        selectorCount: hit.c.selectorCount,
      };
      setActiveBox("origin");
      setMoveNotice("");
      if (draft.addingMore && draft.origin) {
        const members = [
          ...moveMembers(draft),
          { comp: pickedComp, origin: hit.r, label: hit.c.name, source: "bridge" as const },
        ];
        setMoveDraft({
          ...draft,
          stage: "dest",
          members,
          origin: unionRect(members.map((m) => m.origin)) ?? hit.r,
          dest: null,
          addingMore: false,
        });
      } else {
        setMoveDraft({
          ...draft,
          stage: "dest",
          comp: pickedComp,
          appScreen: info.appScreen,
          appState: info.appState,
          origin: hit.r,
          dest: null,
          label: hit.c.name,
          members: undefined,
          styleDraft: initialStyleDraft(hit.r, pickedComp),
        });
      }
      return;
    }
    if (draft.stage === "dest" && draft.origin) {
      setActiveBox("dest");
      const w = draft.styleDraft?.w ?? draft.origin.w;
      const h = draft.styleDraft?.h ?? draft.origin.h;
      setMoveDraft({
        ...draft,
        stage: "done",
        dest: {
          x: Math.round(Math.min(f.w - w, Math.max(0, pt.x - w / 2))),
          y: Math.round(Math.min(f.h - h, Math.max(0, pt.y - h / 2))),
          w,
          h,
        },
      });
      setMoveNotice("");
    }
  }

  // A finished hand-drawn box: the control (pick / origin stage), then
  // its destination. Works in 部品選択 whether or not the bridge replied;
  // a box whose centre covers a known bridge component adopts its
  // name/id/role. A near-tap counts as a default-size box centred there.
  function finishBox(screen: Screen, rect: Rect) {
    const draft = moveDraftRef.current;
    if (!draft || draft.screenId !== screen.id || draft.stage === "done") return;
    const f = frameOf(screen);
    const box: Rect =
      rect.w < 24 || rect.h < 18
        ? {
            x: Math.round(Math.min(f.w - 160, Math.max(0, rect.x + rect.w / 2 - 80))),
            y: Math.round(Math.min(f.h - 56, Math.max(0, rect.y + rect.h / 2 - 28))),
            w: 160,
            h: 56,
          }
        : {
            x: Math.round(Math.max(0, rect.x)),
            y: Math.round(Math.max(0, rect.y)),
            w: Math.round(Math.min(f.w - rect.x, rect.w)),
            h: Math.round(Math.min(f.h - rect.y, rect.h)),
          };
    if (draft.stage === "pick" || draft.stage === "origin") {
      const info = bridgeRef.current[screen.id] ?? emptyBridge;
      // v19: only adopt a known component's identity from a fresh list.
      const hit = (info.stale ? [] : info.components)
        .map((c) => ({ c, r: bridgeRectInFrame(screen, info, c) }))
        .filter(
          ({ r }) =>
            r.x + r.w / 2 >= box.x &&
            r.x + r.w / 2 <= box.x + box.w &&
            r.y + r.h / 2 >= box.y &&
            r.y + r.h / 2 <= box.y + box.h,
        )
        .sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0];
      const boxedComp = hit
        ? {
            id: hit.c.id,
            name: hit.c.name,
            role: hit.c.role,
            appName: info.appName,
            appVersion: info.appVersion,
            appScreen: info.appScreen,
            appState: info.appState,
            appUrl: info.appUrl || (screen.embedUrl ?? ""),
            selector: hit.c.selector,
            componentName: hit.c.componentName,
            sourceFile: hit.c.sourceFile,
            sourcePath: hit.c.sourcePath,
            sourceLine: hit.c.sourceLine,
            sourceColumn: hit.c.sourceColumn,
            style: hit.c.style,
            layout: hit.c.layout,
            className: hit.c.className,
            cssVars: hit.c.cssVars,
            selectorCount: hit.c.selectorCount,
          }
        : null;
      setActiveBox("origin");
      setMoveNotice("");
      if (draft.addingMore && draft.origin) {
        const members = [
          ...moveMembers(draft),
          {
            comp: boxedComp,
            origin: box,
            label: hit ? hit.c.name : "",
            source: "boxed" as const,
          },
        ];
        setMoveDraft({
          ...draft,
          stage: "dest",
          members,
          origin: unionRect(members.map((m) => m.origin)) ?? box,
          dest: null,
          addingMore: false,
        });
      } else {
        setMoveDraft({
          ...draft,
          source: "boxed",
          stage: "dest",
          origin: box,
          dest: null,
          comp: boxedComp,
          // v23: where it was boxed (fresh list only; stale = unknown).
          appScreen: info.stale ? "" : info.appScreen,
          appState: info.stale ? null : info.appState,
          label: hit ? hit.c.name : draft.label,
          members: undefined,
          styleDraft: initialStyleDraft(box, boxedComp),
        });
      }
    } else if (draft.stage === "dest") {
      setActiveBox("dest");
      setMoveDraft({ ...draft, stage: "done", dest: box });
      setMoveNotice("");
    }
  }

  // ---- v10 smooth-drag plumbing -------------------------------------
  // Activation distance: below this a press is a tap (select / pick /
  // place), above it the drag takes over and the ghost follows.
  const DRAG_THRESHOLD_PX = 6;
  function dragCommon(e: React.PointerEvent<HTMLDivElement>): DragCommon {
    return {
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      activated: false,
    };
  }
  function pastThreshold(g: DragCommon, clientX: number, clientY: number): boolean {
    return (
      Math.hypot(clientX - g.startClient.x, clientY - g.startClient.y) > DRAG_THRESHOLD_PX
    );
  }
  // Move the ghost container (and the origin->ghost arrow head) by direct
  // DOM writes. bbox is the ghost's start box, for the arrow endpoint.
  function applyGhostDelta(dx: number, dy: number, bbox: Rect) {
    const el = dragGhostRef.current;
    if (el) el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const arrow = dragArrowRef.current;
    if (arrow) {
      arrow.setAttribute("x2", String(bbox.x + bbox.w / 2 + dx));
      arrow.setAttribute("y2", String(bbox.y + bbox.h / 2 + dy));
    }
  }
  function applyGhostRect(rect: Rect) {
    const el = dragGhostRef.current;
    if (!el) return;
    el.style.left = `${rect.x}px`;
    el.style.top = `${rect.y}px`;
    el.style.width = `${rect.w}px`;
    el.style.height = `${rect.h}px`;
  }
  function applyWorldTransform(v: View) {
    const el = worldRef.current;
    if (el) {
      el.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.scale})`;
    }
  }
  function endDragVisual() {
    setDragVisual(null);
    setDragActive(false);
  }
  // Bridge component under a frame-local point, if any. Exact-inside hits
  // win (smallest first, so a button inside a card picks the button);
  // otherwise a finger-sized pad around each rect counts (v13: a fingertip
  // landing a few px off a small button used to miss the grab entirely and
  // start hand-boxing, so the control never followed the finger). Padded
  // hits go to the nearest rect, then the smallest.
  function bridgeMappedRects(screen: Screen, info: BridgeInfo) {
    const f = frameOf(screen);
    const cache = bridgeMappedCacheRef.current;
    if (
      cache &&
      cache.screenId === screen.id &&
      cache.info === info &&
      cache.w === f.w &&
      cache.h === f.h
    ) {
      return cache.mapped;
    }
    const mapped = info.components.map((c) => ({ c, r: bridgeRectInFrame(screen, info, c) }));
    bridgeMappedCacheRef.current = { screenId: screen.id, info, w: f.w, h: f.h, mapped };
    return mapped;
  }
  function bridgeHitAt(screen: Screen, pt: { x: number; y: number }) {
    const info = bridgeRef.current[screen.id] ?? emptyBridge;
    // v19: never pick from a list that may be the previous screen's.
    if (info.stale) return null;
    const pad = 16 / viewRef.current.scale;
    const mapped = bridgeMappedRects(screen, info);
    const exact = mapped
      .filter(({ r }) => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h)
      .sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0];
    if (exact) return { ...exact, info };
    const distTo = (r: Rect) => {
      const dx = Math.max(r.x - pt.x, 0, pt.x - (r.x + r.w));
      const dy = Math.max(r.y - pt.y, 0, pt.y - (r.y + r.h));
      return Math.hypot(dx, dy);
    };
    const near = mapped
      .map((m) => ({ ...m, dist: distTo(m.r) }))
      .filter((m) => m.dist <= pad)
      .sort((a, b) => a.dist - b.dist || a.r.w * a.r.h - b.r.w * b.r.h)[0];
    return near ? { c: near.c, r: near.r, info } : null;
  }
  function pickedCompOf(
    screen: Screen,
    hit: NonNullable<ReturnType<typeof bridgeHitAt>>,
  ): NonNullable<MoveDraft["comp"]> {
    return {
      id: hit.c.id,
      name: hit.c.name,
      role: hit.c.role,
      appName: hit.info.appName,
      appVersion: hit.info.appVersion,
      appScreen: hit.info.appScreen,
      appState: hit.info.appState,
      appUrl: hit.info.appUrl || (screen.embedUrl ?? ""),
      selector: hit.c.selector,
      componentName: hit.c.componentName,
      sourceFile: hit.c.sourceFile,
      sourcePath: hit.c.sourcePath,
      sourceLine: hit.c.sourceLine,
      sourceColumn: hit.c.sourceColumn,
      style: hit.c.style,
      layout: hit.c.layout,
      className: hit.c.className,
      cssVars: hit.c.cssVars,
      selectorCount: hit.c.selectorCount,
    };
  }
  // Build + show the ghost for a just-activated drag. Runs once per drag;
  // every later move is a transform write on the mounted ghost.
  function activateDragVisual(gesture: Gesture, screen: Screen) {
    setDragActive(true);
    const draft = moveDraftRef.current;
    if (gesture.kind === "dragMove") {
      const items: DragVisualItem[] = [];
      if (gesture.mode === "carry" && draft) {
        for (const m of moveMembers(draft)) {
          items.push({
            key: m.comp?.id || m.label || `m${items.length}`,
            rect: m.origin,
            label: m.comp?.name || m.label.trim() || "部品",
            tone: "bridge",
          });
        }
      } else if (draft?.addingMore && draft.origin) {
        for (const m of moveMembers(draft)) {
          items.push({
            key: m.comp?.id || m.label || `m${items.length}`,
            rect: m.origin,
            label: m.comp?.name || m.label.trim() || "部品",
            tone: "bridge",
          });
        }
        items.push({
          key: gesture.comp?.id || "new",
          rect: gesture.memberRect ?? gesture.origin,
          label: gesture.label,
          tone: "bridge",
        });
      } else {
        items.push({
          key: gesture.comp?.id || "move",
          rect: gesture.origin,
          label: gesture.label,
          tone: "bridge",
        });
      }
      setDragVisual({
        screenId: screen.id,
        bbox: gesture.origin,
        items,
        strokes: [],
        trace: true,
        compIds: [],
        boxWhich:
          gesture.mode === "carry" || draft?.addingMore ? "origin" : null,
        resize: false,
      });
      return;
    }
    if (gesture.kind === "dragComp") {
      const comp = screen.components.find((c) => c.id === gesture.compId);
      if (!comp) return;
      setDragVisual({
        screenId: screen.id,
        bbox: gesture.startRect,
        items: [
          {
            key: comp.id,
            rect: gesture.startRect,
            label: comp.text,
            tone: "placed",
            comp,
          },
        ],
        strokes: [],
        trace: false,
        compIds: [comp.id],
        boxWhich: null,
        resize: false,
      });
      return;
    }
    if (gesture.kind === "dragSelection") {
      const items: DragVisualItem[] = [];
      for (const start of gesture.compStarts) {
        const comp = screen.components.find((c) => c.id === start.id);
        if (!comp) continue;
        items.push({
          key: comp.id,
          rect: { x: start.x, y: start.y, w: comp.w, h: comp.h },
          label: comp.text,
          tone: "placed",
          comp,
        });
      }
      const strokeIds = new Set(gesture.strokeStarts.map((st) => st.id));
      setDragVisual({
        screenId: screen.id,
        bbox: gesture.bbox,
        items,
        strokes: screen.strokes.filter((st) => strokeIds.has(st.id)),
        trace: false,
        compIds: gesture.compStarts.map((c) => c.id),
        boxWhich: null,
        resize: false,
      });
      return;
    }
    if (gesture.kind === "adjustBox") {
      const comp = gesture.compId
        ? screen.components.find((c) => c.id === gesture.compId)
        : undefined;
      setDragVisual({
        screenId: screen.id,
        bbox: gesture.startRect,
        items: [
          {
            key: gesture.which,
            rect: gesture.startRect,
            label:
              gesture.which === "dest"
                ? "移動先"
                : gesture.which === "origin"
                  ? draft?.comp?.name || draft?.label.trim() || "今ここ"
                  : (comp?.text ?? ""),
            tone:
              gesture.which === "dest"
                ? "dest"
                : gesture.which === "origin"
                  ? "origin"
                  : "placed",
            comp,
          },
        ],
        strokes: [],
        trace: false,
        compIds: gesture.compId ? [gesture.compId] : [],
        boxWhich: gesture.which === "comp" ? null : gesture.which,
        resize: gesture.handle !== "move",
      });
    }
  }
  // Extra snap candidates for an existing-control drag: the other bridge
  // controls' rects, so the ghost aligns to real neighbours too.
  function bridgeSnapRects(screen: Screen, excludeIds: Set<string>): Rect[] {
    const info = bridgeRef.current[screen.id] ?? emptyBridge;
    return bridgeMappedRects(screen, info)
      .filter(({ c }) => !excludeIds.has(c.id))
      .map(({ r }) => r);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (prototype) return;
    // Interactive overlay controls (empty-state buttons etc.) keep their
    // own click: capturing the pointer to the canvas would retarget the
    // pointerup and swallow it.
    if (
      (e.target as HTMLElement).closest(
        'button, input, select, textarea, a, [role="menu"]',
      )
    ) {
      return;
    }
    try {
      canvasRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // capture is best-effort
    }
    refreshCanvasRect();
    const p = toCanvas(e.clientX, e.clientY);

    if (pinMode) {
      const screen = screenAt(p);
      if (screen) {
        setActiveScreenId(screen.id);
        // v19: capture which app screen (and scroll position) the pin
        // was placed on, at tap time — only when confirmed fresh, so a
        // pre-navigation name is never recorded by mistake.
        const info = bridgeRef.current[screen.id];
        const fresh = info && !info.stale ? info : null;
        setPendingPin({
          screenId: screen.id,
          x: Math.round(p.x - screen.x),
          y: Math.round(p.y - screen.y),
          appScreen: fresh?.appScreen ?? "",
          appState: fresh?.appState ?? null,
          scrollX: fresh?.scrollX ?? null,
          scrollY: fresh?.scrollY ?? null,
          appName: fresh?.appName ?? "",
          appVersion: fresh?.appVersion ?? "",
          appUrl: fresh?.appUrl ?? "",
          viewportW: fresh?.viewportW ?? 0,
          viewportH: fresh?.viewportH ?? 0,
        });
        setPinMode(false);
        setFeedbackOpen(true);
        setNotice(
          fresh?.appScreen
            ? `ピンを置いた（${screenStateLabel(fresh.appScreen, fresh.appState)}）。要望を書いて送る。`
            : "ピンを置いた。要望を書いて送る。",
        );
      } else {
        setNotice("画面枠の中をタップしてピンを置いてください。");
      }
      return;
    }

    // v13: track touch pointers from the start in every mode (the pick /
    // box / lasso branches used to return before tracking, so a second
    // finger overwrote the drag gesture instead of pinching). A second
    // touch during a one-finger gesture abandons it uncommitted and takes
    // over as pinch; palm touches while the pen is down stay untracked.
    if (
      e.pointerType === "mouse" &&
      gestureRef.current &&
      gestureRef.current.pointerId !== e.pointerId
    ) {
      return;
    }
    if (e.pointerType === "touch" && !penDownRef.current) {
      const active = gestureRef.current;
      if (active?.kind === "pinch") return;
      // A mouse/pen gesture is running (its pointer is not tracked here):
      // ignore the touch rather than stealing the gesture.
      if (active && pointersRef.current.size === 0) return;
      if (active && pointersRef.current.size >= 1 && !pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pointersRef.current.values()];
        const a = pts[0];
        const b = pts[1];
        if (a && b) {
          cancelDragVisualsFor(active);
          setDragActive(true);
          if (active.kind === "lasso") setLassoPoints(null);
          if (active.kind === "box") setBoxDraftRect(null);
          gestureRef.current = {
            ...dragCommon(e),
            activated: true,
            kind: "pinch",
            dist: Math.hypot(a.x - b.x, a.y - b.y),
            midX: (a.x + b.x) / 2,
            midY: (a.y + b.y) / 2,
            view: viewRef.current,
            curView: viewRef.current,
            canvasLeft: canvasRectRef.current?.left ?? 0,
            canvasTop: canvasRectRef.current?.top ?? 0,
          };
        }
        return;
      }
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // v8 lasso selection: pen/finger loop selects components and strokes;
    // dragging inside the current selection moves it together. The pencil
    // case is hidden while lasso is active (selecting), so no conflict.
    if (tool === "lasso" && !moveDraftRef.current) {
      const screen = screenAt(p);
      if (screen) {
        if (e.pointerType !== "pen" && penDownRef.current) return;
        if (e.pointerType === "pen") penDownRef.current = true;
        setActiveScreenId(screen.id);
        const pt = { x: p.x - screen.x, y: p.y - screen.y };
        const selComps = screen.components.filter((c) => selectedCompIds.includes(c.id));
        const selStrokes = screen.strokes.filter((st) => selectedStrokeIds.includes(st.id));
        const bbox = unionRect([...selComps, ...selStrokes.map(strokeRect)]);
        if (
          bbox &&
          screen.id === activeScreenId &&
          pt.x >= bbox.x &&
          pt.x <= bbox.x + bbox.w &&
          pt.y >= bbox.y &&
          pt.y <= bbox.y + bbox.h &&
          !selComps.some((c) => c.locked)
        ) {
          gestureRef.current = {
            ...dragCommon(e),
            kind: "dragSelection",
            screenId: screen.id,
            startPt: pt,
            compStarts: selComps.map((c) => ({ id: c.id, x: c.x, y: c.y })),
            strokeStarts: selStrokes.map((st) => ({ id: st.id, points: st.points })),
            bbox,
            lastDelta: { x: 0, y: 0 },
          };
          return;
        }
        gestureRef.current = { kind: "lasso", screenId: screen.id, points: [pt], pointerId: e.pointerId };
        setLassoPoints([pt]);
        return;
      }
    }

    // Move instruction in progress on its screen (v6/v7, drag feel v10):
    // grab a bridge component and pull it to its destination (a tap still
    // just picks it), grab the picked/boxed origin in dest stage and
    // carry it, drag on empty space to box by hand (whether or not the
    // bridge replied), and adjust the origin/destination boxes by their
    // corner/edge handles or by dragging inside once done. Finger and pen
    // alike; the pen never draws while picking. Other screens and the
    // area outside keep normal pan behaviour.
    const draft = moveDraftRef.current;
    if (draft) {
      const screen = screenAt(p);
      if (screen && screen.id === draft.screenId) {
        if (e.pointerType !== "pen" && penDownRef.current) return;
        setActiveScreenId(screen.id);
        const pt = { x: p.x - screen.x, y: p.y - screen.y };
        const tol = 30 / viewRef.current.scale;
        // v10: grabbing a real control in pick stage starts a drag-move
        // candidate; below the threshold it stays a tap-pick.
        if (draft.stage === "pick" && draft.source === "bridge") {
          const hit = bridgeHitAt(screen, pt);
          const alreadyMember =
            hit !== null &&
            moveMembers(draft).some((m) => m.comp?.id === hit.c.id);
          if (hit && !alreadyMember) {
            if (e.pointerType === "pen") penDownRef.current = true;
            const union =
              draft.addingMore && draft.origin
                ? (unionRect([draft.origin, hit.r]) ?? hit.r)
                : hit.r;
            gestureRef.current = {
              ...dragCommon(e),
              kind: "dragMove",
              mode: "bridgePick",
              screenId: screen.id,
              startPt: pt,
              origin: union,
              memberRect: hit.r,
              comp: pickedCompOf(screen, hit),
              label: hit.c.name,
              lastDelta: { x: 0, y: 0 },
            };
            showHoverFrame(hit.c.id, hit.c.name, hit.r, false);
            return;
          }
        }
        // Handles first (destination on top unless origin was brought front).
        const order: ("origin" | "dest")[] =
          draft.topBox === "origin" ? ["origin", "dest"] : ["dest", "origin"];
        for (const which of order) {
          const rect = draft[which];
          if (!rect) continue;
          const handle = boxHandleAt(rect, pt, tol);
          if (!handle) continue;
          if (e.pointerType === "pen") penDownRef.current = true;
          setActiveBox(which);
          if (which === "origin" ? draft.lockedOrigin : draft.lockedDest) {
            setMoveNotice("この枠はロック中。オブジェクトパネルでロックを外すと動かせる。");
            return;
          }
          // v10: in dest stage, dragging inside the origin carries the
          // control to where it is dropped (handles still resize it;
          // once done, inside-drag adjusts the box as before).
          if (which === "origin" && handle === "move" && draft.stage === "dest") {
            const members = moveMembers(draft);
            gestureRef.current = {
              ...dragCommon(e),
              kind: "dragMove",
              mode: "carry",
              screenId: screen.id,
              startPt: pt,
              origin: rect,
              comp: draft.comp,
              label:
                members.length > 1
                  ? `${members.length}つの部品`
                  : draft.comp?.name || draft.label.trim() || "部品",
              lastDelta: { x: 0, y: 0 },
            };
            return;
          }
          gestureRef.current = {
            ...dragCommon(e),
            kind: "adjustBox",
            screenId: screen.id,
            which,
            handle,
            startPt: pt,
            startRect: rect,
            lastRect: rect,
          };
          return;
        }
        if (draft.stage !== "done") {
          if (e.pointerType === "pen") penDownRef.current = true;
          gestureRef.current = {
            ...dragCommon(e),
            kind: "box",
            screenId: screen.id,
            start: pt,
            currentRect: { x: pt.x, y: pt.y, w: 0, h: 0 },
            moved: false,
          };
          setBoxDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
          return;
        }
        // Done stage, outside both boxes: fall through (touch pans,
        // pen stays blocked by the selecting guard below).
      }
    }

    // Selected placed component: handles resize, inside moves — finger
    // and pen alike, and the pen draws no line while adjusting.
    if (activeScreen && selectedComp && !(e.pointerType !== "pen" && penDownRef.current)) {
      const screen = screenAt(p);
      if (screen && screen.id === activeScreen.id) {
        const pt = { x: p.x - screen.x, y: p.y - screen.y };
        const handle = boxHandleAt(selectedComp, pt, 30 / viewRef.current.scale);
        if (handle) {
          if (e.pointerType === "pen") penDownRef.current = true;
          if (selectedComp.locked) {
            setNotice("この部品はロック中。オブジェクトパネルでロックを外すと動かせる。");
            return;
          }
          const startRect = {
            x: selectedComp.x,
            y: selectedComp.y,
            w: selectedComp.w,
            h: selectedComp.h,
          };
          gestureRef.current = {
            ...dragCommon(e),
            kind: "adjustBox",
            screenId: screen.id,
            which: "comp",
            compId: selectedComp.id,
            handle,
            startPt: pt,
            startRect,
            lastRect: startRect,
          };
          return;
        }
      }
    }

    if (e.pointerType === "pen") {
      penDownRef.current = true;
      // v7/v9: while picking an existing control (or lassoing) the pen
      // draws/erases nothing — not on the pick screen after the
      // destination is set, and not on any other screen either, whatever
      // its background kind. (Pick taps / hand-boxing / the lasso loop
      // itself are handled above.)
      if (embedModeRef.current === "select" || moveDraftRef.current || tool === "lasso")
        return;
      const screen = screenAt(p);
      if (!screen) return;
      setActiveScreenId(screen.id);
      if (tool === "eraser") {
        const gesture: Gesture = { kind: "erase", screenId: screen.id, recorded: false, pointerId: e.pointerId };
        gestureRef.current = gesture;
        eraseAt(screen, p, gesture);
      } else {
        gestureRef.current = { kind: "draw", screenId: screen.id, pointerId: e.pointerId };
        setDraft({
          id: uid(),
          tool: tool === "highlighter" ? "highlighter" : "pen",
          color,
          width: WIDTHS[widthIdx] ?? 4,
          points: [{ x: p.x - screen.x, y: p.y - screen.y }],
          // v19: record the app screen being red-lined (confirmed
          // fresh only; unknown stays frame-attached as before).
          appScreen: freshAppScreen(bridgeRef.current[screen.id]) || undefined,
          appState: freshAppState(bridgeRef.current[screen.id]),
        });
      }
      return;
    }

    // Palm rejection: touches while the pen is down are ignored.
    if (penDownRef.current) return;

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        // A second finger takes over: any one-finger drag in flight is
        // abandoned uncommitted, its ghost removed.
        if (gestureRef.current) cancelDragVisualsFor(gestureRef.current);
        gestureRef.current = {
          ...dragCommon(e),
          activated: true,
          kind: "pinch",
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          midX: (a.x + b.x) / 2,
          midY: (a.y + b.y) / 2,
          view: viewRef.current,
          curView: viewRef.current,
          canvasLeft: canvasRectRef.current?.left ?? 0,
          canvasTop: canvasRectRef.current?.top ?? 0,
        };
      }
      return;
    }

    const screen = screenAt(p);
    if (screen) {
      const comp = compAt(screen, p);
      setActiveScreenId(screen.id);
      const pt = { x: p.x - screen.x, y: p.y - screen.y };
      // Dragging inside a selected stroke's box moves the selection.
      if (!comp && screen.id === activeScreenId && selectedStrokeIds.length > 0) {
        const selComps = screen.components.filter((c) => selectedCompIds.includes(c.id));
        const selStrokes = screen.strokes.filter((st) => selectedStrokeIds.includes(st.id));
        const bbox = unionRect([...selComps, ...selStrokes.map(strokeRect)]);
        if (
          bbox &&
          pt.x >= bbox.x &&
          pt.x <= bbox.x + bbox.w &&
          pt.y >= bbox.y &&
          pt.y <= bbox.y + bbox.h
        ) {
          gestureRef.current = {
            ...dragCommon(e),
            kind: "dragSelection",
            screenId: screen.id,
            startPt: pt,
            compStarts: selComps.map((c) => ({ id: c.id, x: c.x, y: c.y })),
            strokeStarts: selStrokes.map((st) => ({ id: st.id, points: st.points })),
            bbox,
            lastDelta: { x: 0, y: 0 },
          };
          return;
        }
      }
      if (comp) {
        const inSelection = screen.id === activeScreenId && selectedCompIds.includes(comp.id);
        if (!inSelection) selectCompWithGroup(screen, comp);
        else setSelectedCompId(comp.id);
        if (comp.locked) {
          setNotice("この部品はロック中。オブジェクトパネルでロックを外すと動かせる。");
          return;
        }
        const selComps = inSelection
          ? screen.components.filter((c) => selectedCompIds.includes(c.id))
          : comp.groupId
            ? screen.components.filter((c) => c.groupId === comp.groupId)
            : [comp];
        const selStrokes = comp.groupId
          ? screen.strokes.filter(
              (st) =>
                st.groupId === comp.groupId &&
                strokeOnAppScreen(
                  st,
                  bridgeRef.current[screen.id]?.appScreen ?? "",
                  bridgeRef.current[screen.id]?.appState ?? null,
                ),
            )
          : inSelection
            ? screen.strokes.filter((st) => selectedStrokeIds.includes(st.id))
            : [];
        if (selComps.length + selStrokes.length > 1) {
          const bbox = unionRect([...selComps, ...selStrokes.map(strokeRect)]);
          if (bbox) {
            gestureRef.current = {
              ...dragCommon(e),
              kind: "dragSelection",
              screenId: screen.id,
              startPt: pt,
              compStarts: selComps.map((c) => ({ id: c.id, x: c.x, y: c.y })),
              strokeStarts: selStrokes.map((st) => ({ id: st.id, points: st.points })),
              bbox,
              lastDelta: { x: 0, y: 0 },
            };
            return;
          }
        }
        gestureRef.current = {
          ...dragCommon(e),
          kind: "dragComp",
          screenId: screen.id,
          compId: comp.id,
          startPt: pt,
          startRect: { x: comp.x, y: comp.y, w: comp.w, h: comp.h },
          lastDelta: { x: 0, y: 0 },
        };
        return;
      }
      gestureRef.current = {
        ...dragCommon(e),
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        tx: viewRef.current.tx,
        ty: viewRef.current.ty,
        curTx: viewRef.current.tx,
        curTy: viewRef.current.ty,
        moved: false,
        tapDeselect: true,
      };
      return;
    }
    const header = headerAt(p);
    if (header) {
      setActiveScreenId(header.id);
      clearSelection();
      gestureRef.current = {
        ...dragCommon(e),
        kind: "dragScreen",
        screenId: header.id,
        dx: p.x - header.x,
        dy: p.y - header.y,
        startPos: { x: header.x, y: header.y },
        lastPos: { x: header.x, y: header.y },
      };
      return;
    }
    gestureRef.current = {
      ...dragCommon(e),
      kind: "pan",
      startX: e.clientX,
      startY: e.clientY,
      tx: viewRef.current.tx,
      ty: viewRef.current.ty,
      curTx: viewRef.current.tx,
      curTy: viewRef.current.ty,
      moved: false,
      tapDeselect: true,
    };
  }

  // v10: pointermove is coalesced into one rAF. Drags process only the
  // latest point per frame (writing a DOM transform); pen drawing /
  // erasing process every coalesced point so the line stays faithful.
  type MovePoint = {
    clientX: number;
    clientY: number;
    pointerId: number;
    pointerType: string;
  };
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const native = e.nativeEvent;
    const coalesced =
      typeof native.getCoalescedEvents === "function"
        ? native.getCoalescedEvents()
        : [];
    const kind = gestureRef.current?.kind;
    if (kind === "draw" || kind === "erase" || kind === "lasso") {
      // Pen strokes keep every coalesced point so the line is faithful.
      if (coalesced.length > 0) {
        for (const c of coalesced) {
          pendingMovesRef.current.push({
            clientX: c.clientX,
            clientY: c.clientY,
            pointerId: e.pointerId,
            pointerType: e.pointerType,
          });
        }
      } else {
        pendingMovesRef.current.push({
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
        });
      }
    } else {
      // v18: drags / pan / pinch / hover only ever use the freshest
      // point per frame — keep just that one (from the coalesced list
      // when available) instead of queueing every intermediate point.
      const last = coalesced[coalesced.length - 1];
      pendingMovesRef.current = [
        {
          clientX: last?.clientX ?? e.clientX,
          clientY: last?.clientY ?? e.clientY,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
        },
      ];
    }
    if (!moveRafRef.current) {
      moveRafRef.current = requestAnimationFrame(() => {
        moveRafRef.current = 0;
        processPendingMoves();
      });
    }
  }
  function processPendingMoves() {
    const points = pendingMovesRef.current;
    pendingMovesRef.current = [];
    if (points.length === 0) return;
    const kind = gestureRef.current?.kind;
    if (kind === "draw" || kind === "erase" || kind === "lasso") {
      for (const pt of points) processPointerMove(pt);
    } else {
      const last = points[points.length - 1];
      if (last) processPointerMove(last);
    }
  }
  function flushPendingMoves() {
    if (moveRafRef.current) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = 0;
    }
    processPendingMoves();
  }

  function processPointerMove(m: MovePoint) {
    const gesture = gestureRef.current;
    const p = toCanvas(m.clientX, m.clientY);
    // v8: only the bridge component under / near the pointer shows its
    // frame + name label. While a press is active the ghost carries
    // the label, so hover updates pause during any gesture. v24: the
    // hover frame is written straight to the DOM (no state), so
    // moving across controls re-renders nothing.
    if (!gesture) {
      const draftNow = moveDraftRef.current;
      if (draftNow && draftNow.source === "bridge" && draftNow.stage !== "done") {
        const screen = docRef.current.screens.find((sc) => sc.id === draftNow.screenId);
        const info = screen ? (bridgeRef.current[screen.id] ?? emptyBridge) : null;
        if (screen && info && !info.stale && info.components.length > 0) {
          const pt = { x: p.x - screen.x, y: p.y - screen.y };
          const pad = 28 / viewRef.current.scale;
          const hit = bridgeMappedRects(screen, info)
            .filter(
              ({ r }) =>
                pt.x >= r.x - pad && pt.x <= r.x + r.w + pad && pt.y >= r.y - pad && pt.y <= r.y + r.h + pad,
            )
            .sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0];
          if (hit) {
            const picked = moveMembers(draftNow).some((m) => m.comp?.id === hit.c.id);
            showHoverFrame(hit.c.id, hit.c.name, hit.r, picked);
          } else if (hoverInfoRef.current) {
            clearHoverFrame();
          }
        }
      }
      return;
    }
    // v13: a gesture only follows its own pointer (pinch follows both).
    // Another finger resting/moving must not drag the ghost or draw.
    if (gesture.kind !== "pinch" && m.pointerId !== gesture.pointerId) return;
    if (pointersRef.current.has(m.pointerId)) {
      pointersRef.current.set(m.pointerId, { x: m.clientX, y: m.clientY });
    }

    if (gesture.kind === "draw") {
      const screen = docRef.current.screens.find((s) => s.id === gesture.screenId);
      if (!screen) return;
      const f = frameOf(screen);
      const pt = {
        x: Math.min(f.w, Math.max(0, p.x - screen.x)),
        y: Math.min(f.h, Math.max(0, p.y - screen.y)),
      };
      // v24: append to the ref + write the polyline directly. The
      // draft state only changes at stroke start/end, so drawing a
      // line re-renders nothing per point/frame.
      const d = draftRef.current;
      if (!d) return;
      const last = d.points[d.points.length - 1];
      if (last && Math.hypot(last.x - pt.x, last.y - pt.y) < 1.2) return;
      d.points.push(pt);
      draftPointsStrRef.current += `${draftPointsStrRef.current ? " " : ""}${pt.x},${pt.y}`;
      draftLineElRef.current?.setAttribute("points", draftPointsStrRef.current);
      return;
    }
    if (gesture.kind === "lasso") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (!screen) return;
      const pt = { x: p.x - screen.x, y: p.y - screen.y };
      const last = gesture.points[gesture.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 4 / viewRef.current.scale) {
        gesture.points = [...gesture.points, pt];
        // Direct DOM write; the state copy only seeds the polygon once.
        lassoPolyRef.current?.setAttribute(
          "points",
          gesture.points.map((q) => `${q.x},${q.y}`).join(" "),
        );
      }
      return;
    }
    if (gesture.kind === "erase") {
      const screen = docRef.current.screens.find((s) => s.id === gesture.screenId);
      if (screen) eraseAt(screen, p, gesture);
      return;
    }
    if (gesture.kind === "box") {
      const screen = docRef.current.screens.find((s) => s.id === gesture.screenId);
      if (!screen) return;
      const f = frameOf(screen);
      const cur = {
        x: Math.min(f.w, Math.max(0, p.x - screen.x)),
        y: Math.min(f.h, Math.max(0, p.y - screen.y)),
      };
      if (Math.hypot(cur.x - gesture.start.x, cur.y - gesture.start.y) > 12 / viewRef.current.scale) {
        if (!gesture.moved) setDragActive(true);
        gesture.moved = true;
      }
      gesture.currentRect = {
        x: Math.min(gesture.start.x, cur.x),
        y: Math.min(gesture.start.y, cur.y),
        w: Math.abs(cur.x - gesture.start.x),
        h: Math.abs(cur.y - gesture.start.y),
      };
      const el = boxDraftElRef.current;
      if (el) {
        el.style.left = `${gesture.currentRect.x}px`;
        el.style.top = `${gesture.currentRect.y}px`;
        el.style.width = `${gesture.currentRect.w}px`;
        el.style.height = `${gesture.currentRect.h}px`;
      }
      return;
    }

    // ---- v10 drags: threshold, ghost, transform-only motion ----
    // v24: no snap / guide / distance work per move — the ghost
    // follows the finger exactly (one transform write), and snap runs
    // once on release in endPointer.
    if (gesture.kind === "dragMove") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (!screen) return;
      if (!gesture.activated) {
        if (!pastThreshold(gesture, m.clientX, m.clientY)) return;
        gesture.activated = true;
        setMoveNotice("");
        activateDragVisual(gesture, screen);
      }
      const f = frameOf(screen);
      const pt = { x: p.x - screen.x, y: p.y - screen.y };
      const proposed: Rect = {
        ...gesture.origin,
        x: Math.round(
          Math.min(f.w - gesture.origin.w, Math.max(0, gesture.origin.x + pt.x - gesture.startPt.x)),
        ),
        y: Math.round(
          Math.min(f.h - gesture.origin.h, Math.max(0, gesture.origin.y + pt.y - gesture.startPt.y)),
        ),
      };
      gesture.lastDelta = {
        x: proposed.x - gesture.origin.x,
        y: proposed.y - gesture.origin.y,
      };
      applyGhostDelta(gesture.lastDelta.x, gesture.lastDelta.y, gesture.origin);
      return;
    }
    if (gesture.kind === "dragSelection") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (!screen) return;
      if (!gesture.activated) {
        if (!pastThreshold(gesture, m.clientX, m.clientY)) return;
        gesture.activated = true;
        activateDragVisual(gesture, screen);
      }
      const f = frameOf(screen);
      const pt = { x: p.x - screen.x, y: p.y - screen.y };
      let dx = pt.x - gesture.startPt.x;
      let dy = pt.y - gesture.startPt.y;
      dx = Math.round(Math.min(f.w - gesture.bbox.w - gesture.bbox.x, Math.max(-gesture.bbox.x, dx)));
      dy = Math.round(Math.min(f.h - gesture.bbox.h - gesture.bbox.y, Math.max(-gesture.bbox.y, dy)));
      gesture.lastDelta = { x: dx, y: dy };
      applyGhostDelta(dx, dy, gesture.bbox);
      return;
    }
    if (gesture.kind === "adjustBox") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (!screen) return;
      if (!gesture.activated) {
        if (!pastThreshold(gesture, m.clientX, m.clientY)) return;
        gesture.activated = true;
        activateDragVisual(gesture, screen);
      }
      const f = frameOf(screen);
      const rect = adjustedRect(
        gesture.startRect,
        gesture.handle,
        p.x - screen.x - gesture.startPt.x,
        p.y - screen.y - gesture.startPt.y,
        f,
      );
      gesture.lastRect = rect;
      if (gesture.handle === "move") {
        applyGhostDelta(
          rect.x - gesture.startRect.x,
          rect.y - gesture.startRect.y,
          gesture.startRect,
        );
      } else {
        applyGhostRect(rect);
      }
      return;
    }
    if (gesture.kind === "dragComp") {
      const screen = docRef.current.screens.find((s) => s.id === gesture.screenId);
      if (!screen) return;
      if (!gesture.activated) {
        if (!pastThreshold(gesture, m.clientX, m.clientY)) return;
        gesture.activated = true;
        activateDragVisual(gesture, screen);
      }
      const f = frameOf(screen);
      const pt = { x: p.x - screen.x, y: p.y - screen.y };
      const proposed: Rect = {
        x: Math.round(
          Math.min(
            f.w - 32,
            Math.max(-gesture.startRect.w + 32, gesture.startRect.x + pt.x - gesture.startPt.x),
          ),
        ),
        y: Math.round(
          Math.min(f.h - 24, Math.max(0, gesture.startRect.y + pt.y - gesture.startPt.y)),
        ),
        w: gesture.startRect.w,
        h: gesture.startRect.h,
      };
      gesture.lastDelta = {
        x: proposed.x - gesture.startRect.x,
        y: proposed.y - gesture.startRect.y,
      };
      applyGhostDelta(gesture.lastDelta.x, gesture.lastDelta.y, gesture.startRect);
      return;
    }

    if (m.pointerType === "pen") return;
    if (penDownRef.current) return;
    pointersRef.current.set(m.pointerId, { x: m.clientX, y: m.clientY });

    if (gesture.kind === "pinch") {
      const pts = [...pointersRef.current.values()];
      const a = pts[0];
      const b = pts[1];
      if (!a || !b || gesture.dist === 0) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const scale = Math.min(3, Math.max(0.06, (gesture.view.scale * dist) / gesture.dist));
      // Canvas point that was under the original midpoint stays under the new one.
      const anchorX = (gesture.midX - gesture.canvasLeft - gesture.view.tx) / gesture.view.scale;
      const anchorY = (gesture.midY - gesture.canvasTop - gesture.view.ty) / gesture.view.scale;
      gesture.curView = {
        scale,
        tx: midX - gesture.canvasLeft - anchorX * scale,
        ty: midY - gesture.canvasTop - anchorY * scale,
      };
      applyWorldTransform(gesture.curView);
      return;
    }
    if (gesture.kind === "pan") {
      const dx = m.clientX - gesture.startX;
      const dy = m.clientY - gesture.startY;
      if (!gesture.moved && Math.hypot(dx, dy) > 4) {
        gesture.moved = true;
        setDragActive(true);
      }
      gesture.activated = gesture.moved;
      gesture.curTx = gesture.tx + dx;
      gesture.curTy = gesture.ty + dy;
      if (gesture.moved) {
        applyWorldTransform({ ...viewRef.current, tx: gesture.curTx, ty: gesture.curTy });
      }
      return;
    }
    if (gesture.kind === "dragScreen") {
      if (!gesture.activated && !pastThreshold(gesture, m.clientX, m.clientY)) return;
      if (!gesture.activated) setDragActive(true);
      gesture.activated = true;
      gesture.lastPos = {
        x: Math.round(p.x - gesture.dx),
        y: Math.round(p.y - gesture.dy),
      };
      const el = screenWrapRefs.current.get(gesture.screenId);
      if (el) {
        el.style.transform = `translate3d(${gesture.lastPos.x - gesture.startPos.x}px, ${gesture.lastPos.y - gesture.startPos.y}px, 0)`;
      }
      return;
    }
  }

  // Pointerup commits a drag exactly once; pointercancel reverts it to
  // the pre-drag position (nothing was written to state during the drag,
  // so reverting is just removing the ghost / transform).
  function endPointer(e: React.PointerEvent<HTMLDivElement>, cancelled = false) {
    if (cancelled) {
      if (moveRafRef.current) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = 0;
      }
      pendingMovesRef.current = [];
    } else {
      // Land exactly where the finger lifted, even if the last move is
      // still queued for the next frame.
      pendingMovesRef.current.push({
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
      });
      flushPendingMoves();
    }
    const gesture = gestureRef.current;
    pointersRef.current.delete(e.pointerId);
    if (e.pointerType === "pen") penDownRef.current = false;
    if (!gesture) return;
    // v13: only the gesture's own pointer ends it (pinch ends when either
    // finger lifts). A resting second finger lifting must not drop the
    // drag mid-pull.
    if (gesture.kind !== "pinch" && e.pointerId !== gesture.pointerId) return;
    gestureRef.current = null;
    setDragActive(false);

    if (cancelled) {
      cancelDragVisualsFor(gesture);
      if (gesture.kind === "lasso") setLassoPoints(null);
      if (gesture.kind === "box") setBoxDraftRect(null);
      if (gesture.kind === "draw") setDraft(null);
      if (gesture.kind === "pan" || gesture.kind === "pinch") {
        applyWorldTransform(viewRef.current);
      }
      return;
    }

    if (gesture.kind === "lasso") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      const poly = gesture.points;
      setLassoPoints(null);
      if (!screen) return;
      const bbox = unionRect(poly.map((pt) => ({ x: pt.x, y: pt.y, w: 0, h: 0 })));
      const isTap = !bbox || (bbox.w < 14 / viewRef.current.scale && bbox.h < 14 / viewRef.current.scale);
      if (isTap) {
        // Tap in lasso mode toggles one component / stroke.
        const pt = poly[0] ?? { x: 0, y: 0 };
        const comp = [...screen.components]
          .sort((a, b) => b.z - a.z)
          .find((c) => pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h);
        if (comp) {
          if (selectedCompIds.includes(comp.id) && screen.id === activeScreenId) {
            selectObjects(
              screen,
              selectedCompIds.filter((x) => x !== comp.id),
              selectedStrokeIds,
            );
          } else if (screen.id === activeScreenId) {
            selectObjects(screen, [...selectedCompIds, comp.id], selectedStrokeIds);
          } else {
            selectObjects(screen, [comp.id], []);
          }
          return;
        }
        const tol = 22 / viewRef.current.scale;
        const appScreen = bridgeRef.current[screen.id]?.appScreen ?? "";
        const appState = bridgeRef.current[screen.id]?.appState ?? null;
        const stroke = [...screen.strokes]
          .reverse()
          .find(
            (st) =>
              strokeOnAppScreen(st, appScreen, appState) &&
              st.points.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < tol + st.width),
          );
        if (stroke) {
          if (selectedStrokeIds.includes(stroke.id) && screen.id === activeScreenId) {
            selectObjects(
              screen,
              selectedCompIds,
              selectedStrokeIds.filter((x) => x !== stroke.id),
            );
          } else if (screen.id === activeScreenId) {
            selectObjects(screen, selectedCompIds, [...selectedStrokeIds, stroke.id]);
          } else {
            selectObjects(screen, [], [stroke.id]);
          }
          return;
        }
        clearSelection();
        return;
      }
      const compIds = screen.components
        .filter((c) => pointInPolygon({ x: c.x + c.w / 2, y: c.y + c.h / 2 }, poly))
        .map((c) => c.id);
      const appScreen = bridgeRef.current[screen.id]?.appScreen ?? "";
      const appState = bridgeRef.current[screen.id]?.appState ?? null;
      const strokeIds = screen.strokes
        .filter((st) => {
          if (!strokeOnAppScreen(st, appScreen, appState)) return false;
          const r = strokeRect(st);
          return pointInPolygon({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, poly);
        })
        .map((st) => st.id);
      selectObjects(screen, compIds, strokeIds);
      return;
    }
    if (gesture.kind === "dragMove") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      const draft = moveDraftRef.current;
      endDragVisual();
      if (!screen || !draft || draft.screenId !== screen.id) return;
      if (!gesture.activated) {
        // A tap: bridgePick still just picks the control (dest stage);
        // carry tapped inside the origin does nothing.
        if (gesture.mode === "bridgePick") pickMovePoint(screen, gesture.startPt);
        return;
      }
      // v24: snap once, on release (never per move).
      {
        const f = frameOf(screen);
        const proposedDest: Rect = {
          ...gesture.origin,
          x: gesture.origin.x + gesture.lastDelta.x,
          y: gesture.origin.y + gesture.lastDelta.y,
        };
        const snapped = snapFor(gesture, screen, proposedDest, () => {
          const exclude = new Set<string>();
          if (gesture.comp) exclude.add(gesture.comp.id);
          for (const member of moveMembers(draft)) {
            if (member.comp) exclude.add(member.comp.id);
          }
          return { excludeIds: new Set<string>(), extraRects: bridgeSnapRects(screen, exclude) };
        });
        gesture.lastDelta = {
          x: Math.min(f.w - gesture.origin.w, Math.max(0, snapped.rect.x)) - gesture.origin.x,
          y: Math.min(f.h - gesture.origin.h, Math.max(0, snapped.rect.y)) - gesture.origin.y,
        };
      }
      const dest: Rect = {
        ...gesture.origin,
        x: gesture.origin.x + gesture.lastDelta.x,
        y: gesture.origin.y + gesture.lastDelta.y,
      };
      setActiveBox("dest");
      setMoveNotice("");
      if (gesture.mode === "carry") {
        setMoveDraft({ ...draft, stage: "done", dest });
      } else if (draft.addingMore && draft.origin) {
        const members = [
          ...moveMembers(draft),
          {
            comp: gesture.comp,
            origin: gesture.memberRect ?? gesture.origin,
            label: gesture.label,
            source: "bridge" as const,
          },
        ];
        setMoveDraft({
          ...draft,
          stage: "done",
          members,
          origin: gesture.origin,
          dest,
          addingMore: false,
        });
      } else {
        setMoveDraft({
          ...draft,
          stage: "done",
          comp: gesture.comp,
          origin: gesture.memberRect ?? gesture.origin,
          dest: {
            ...(gesture.memberRect ?? gesture.origin),
            x: (gesture.memberRect ?? gesture.origin).x + gesture.lastDelta.x,
            y: (gesture.memberRect ?? gesture.origin).y + gesture.lastDelta.y,
          },
          label: gesture.label,
          members: undefined,
          styleDraft: initialStyleDraft(
            gesture.memberRect ?? gesture.origin,
            gesture.comp,
          ),
        });
      }
      return;
    }
    if (gesture.kind === "dragSelection") {
      endDragVisual();
      if (!gesture.activated) return;
      // v24: snap once, on release.
      const selScreen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (selScreen) {
        const f = frameOf(selScreen);
        const proposed = {
          ...gesture.bbox,
          x: gesture.bbox.x + gesture.lastDelta.x,
          y: gesture.bbox.y + gesture.lastDelta.y,
        };
        const snapped = snapFor(gesture, selScreen, proposed, () => ({
          excludeIds: new Set(gesture.compStarts.map((c) => c.id)),
        }));
        gesture.lastDelta = {
          x: Math.round(
            Math.min(f.w - gesture.bbox.w - gesture.bbox.x, Math.max(-gesture.bbox.x, snapped.rect.x - gesture.bbox.x)),
          ),
          y: Math.round(
            Math.min(f.h - gesture.bbox.h - gesture.bbox.y, Math.max(-gesture.bbox.y, snapped.rect.y - gesture.bbox.y)),
          ),
        };
      }
      const { x: dx, y: dy } = gesture.lastDelta;
      if (dx === 0 && dy === 0) return;
      const compPos = new Map(gesture.compStarts.map((c) => [c.id, c]));
      const strokePos = new Map(gesture.strokeStarts.map((st) => [st.id, st.points]));
      pushHistory();
      updateScreen(gesture.screenId, (sc) => ({
        ...sc,
        components: sc.components.map((c) => {
          const start = compPos.get(c.id);
          return start ? { ...c, x: Math.round(start.x + dx), y: Math.round(start.y + dy) } : c;
        }),
        strokes: sc.strokes.map((st) => {
          const pts = strokePos.get(st.id);
          return pts
            ? { ...st, points: pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) }
            : st;
        }),
      }));
      return;
    }
    if (gesture.kind === "dragComp") {
      endDragVisual();
      if (!gesture.activated) return;
      // v24: snap once, on release.
      const compScreen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      if (compScreen) {
        const proposed: Rect = {
          ...gesture.startRect,
          x: gesture.startRect.x + gesture.lastDelta.x,
          y: gesture.startRect.y + gesture.lastDelta.y,
        };
        const snapped = snapFor(gesture, compScreen, proposed, () => ({
          excludeIds: new Set([gesture.compId]),
        }));
        gesture.lastDelta = {
          x: snapped.rect.x - gesture.startRect.x,
          y: snapped.rect.y - gesture.startRect.y,
        };
      }
      const { x: dx, y: dy } = gesture.lastDelta;
      if (dx === 0 && dy === 0) return;
      pushHistory();
      updateScreen(gesture.screenId, (s) => ({
        ...s,
        components: s.components.map((c) =>
          c.id === gesture.compId
            ? { ...c, x: gesture.startRect.x + dx, y: gesture.startRect.y + dy }
            : c,
        ),
      }));
      return;
    }
    if (gesture.kind === "box") {
      const screen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
      const cur = moveDraftRef.current;
      if (screen && cur) {
        if (!gesture.moved && (cur.stage === "pick" || (cur.stage === "dest" && cur.source === "bridge"))) {
          // A tap: pick the bridge component, or place the destination.
          pickMovePoint(screen, gesture.start);
        } else {
          finishBox(screen, gesture.currentRect);
        }
      }
      setBoxDraftRect(null);
      return;
    }
    if (gesture.kind === "adjustBox") {
      endDragVisual();
      if (!gesture.activated) return;
      // v24: snap once, on release (move handle only, as before).
      if (gesture.handle === "move") {
        const boxScreen = docRef.current.screens.find((sc) => sc.id === gesture.screenId);
        if (boxScreen) {
          const f = frameOf(boxScreen);
          const snapped = snapFor(gesture, boxScreen, gesture.lastRect, () => ({
            excludeIds: new Set(gesture.compId ? [gesture.compId] : []),
          }));
          gesture.lastRect = {
            ...snapped.rect,
            x: Math.min(f.w - gesture.lastRect.w, Math.max(0, snapped.rect.x)),
            y: Math.min(f.h - gesture.lastRect.h, Math.max(0, snapped.rect.y)),
          };
        }
      }
      const rect = gesture.lastRect;
      const changed =
        rect.x !== gesture.startRect.x ||
        rect.y !== gesture.startRect.y ||
        rect.w !== gesture.startRect.w ||
        rect.h !== gesture.startRect.h;
      if (!changed) return;
      if (gesture.which === "comp") {
        pushHistory();
        updateScreen(gesture.screenId, (sc) => ({
          ...sc,
          components: sc.components.map((c) =>
            c.id === gesture.compId ? { ...c, ...rect } : c,
          ),
        }));
      } else {
        const cur = moveDraftRef.current;
        if (cur && cur.screenId === gesture.screenId) {
          // Group origin box: members shift with the bounding box.
          if (gesture.which === "origin" && cur.members) {
            const dx = rect.x - gesture.startRect.x;
            const dy = rect.y - gesture.startRect.y;
            setMoveDraft({
              ...cur,
              origin: rect,
              members: cur.members.map((member) => ({
                ...member,
                origin: {
                  ...member.origin,
                  x: member.origin.x + dx,
                  y: member.origin.y + dy,
                },
              })),
            });
          } else {
            setMoveDraft({ ...cur, [gesture.which]: rect });
          }
        }
      }
      return;
    }
    if (gesture.kind === "draw") {
      const stroke = draftRef.current;
      if (stroke && stroke.points.length > 0) {
        updateScreen(gesture.screenId, (s) => ({ ...s, strokes: [...s.strokes, stroke] }), true);
      }
      setDraft(null);
      return;
    }
    if (gesture.kind === "pinch") {
      setView(gesture.curView);
      applyWorldTransform(gesture.curView);
      return;
    }
    if (gesture.kind === "pan") {
      if (gesture.moved) {
        const next = { ...viewRef.current, tx: gesture.curTx, ty: gesture.curTy };
        setView(next);
        applyWorldTransform(next);
      } else if (gesture.tapDeselect) {
        clearSelection();
      }
      return;
    }
    if (gesture.kind === "dragScreen") {
      const el = screenWrapRefs.current.get(gesture.screenId);
      if (el) el.style.transform = "";
      if (
        gesture.activated &&
        (gesture.lastPos.x !== gesture.startPos.x ||
          gesture.lastPos.y !== gesture.startPos.y)
      ) {
        pushHistory();
        updateScreen(gesture.screenId, (s) => ({
          ...s,
          x: gesture.lastPos.x,
          y: gesture.lastPos.y,
        }));
      }
      return;
    }
    // erase: already applied live; nothing to commit.
  }
  function cancelDragVisualsFor(gesture: Gesture) {
    endDragVisual();
    if (gesture.kind === "dragScreen") {
      const el = screenWrapRefs.current.get(gesture.screenId);
      if (el) el.style.transform = "";
    }
  }

  // ---- document operations
  function addScreen(kind: ScreenKind, orientation: Orientation = defaultOrientation(kind)) {
    const screens = docRef.current.screens;
    const maxX = screens.length ? Math.max(...screens.map((s) => s.x + frameOf(s).w)) : -20;
    const count =
      screens.filter((s) => s.kind === kind && orientationOf(s) === orientation).length + 1;
    const screen: Screen = {
      id: uid(),
      name: `${FRAME[kind].label}${orientation === "landscape" ? "横" : "縦"} ${count}`,
      kind,
      orientation,
      x: maxX + 60,
      y: 40,
      bgKey: null,
      bgKind: "none",
      embedUrl: null,
      components: [],
      strokes: [],
    };
    const next = { version: 1 as const, screens: [...screens, screen] };
    commit(next);
    setActiveScreenId(screen.id);
    clearSelection();
    requestAnimationFrame(() => fitView(next.screens));
  }

  // Portrait <-> landscape: frame swaps size, components and strokes scale
  // by relative position so nothing is lost; screenshot / URL-embed
  // backgrounds stay, and feedback pins follow via pinPosIn.
  function toggleOrientation(screen: Screen) {
    const from = frameOf(screen);
    const nextOrientation: Orientation =
      orientationOf(screen) === "landscape" ? "portrait" : "landscape";
    const to = FRAME[screen.kind][nextOrientation];
    const sx = to.w / from.w;
    const sy = to.h / from.h;
    updateScreen(
      screen.id,
      (sc) => ({
        ...sc,
        orientation: nextOrientation,
        components: sc.components.map((c) => ({
          ...c,
          x: Math.round(c.x * sx),
          y: Math.round(c.y * sy),
          w: Math.max(10, Math.round(c.w * sx)),
          h: Math.max(10, Math.round(c.h * sy)),
        })),
        strokes: sc.strokes.map((st) => ({
          ...st,
          points: st.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })),
        })),
      }),
      true,
    );
    setActiveScreenId(screen.id);
    if (pendingPin?.screenId === screen.id) {
      setPendingPin({ ...pendingPin, x: Math.round(pendingPin.x * sx), y: Math.round(pendingPin.y * sy) });
    }
    setNotice(
      `「${screen.name}」を${nextOrientation === "landscape" ? "横向き" : "縦向き"}にした（${to.w}×${to.h}）。部品・線・ピンは相対位置で追従する。`,
    );
  }

  // New screen whose background is the live app itself (URL embed), so no
  // screenshot is needed before red-lining.
  function addEmbedScreen() {
    const screens = docRef.current.screens;
    const maxX = screens.length ? Math.max(...screens.map((s) => s.x + frameOf(s).w)) : -20;
    const url = normalizeEmbedUrl(appUrl);
    const screen: Screen = {
      id: uid(),
      name: url ? `${appName || name}（URL）` : "URL埋め込み",
      kind: "ipad",
      orientation: "portrait",
      x: maxX + 60,
      y: 40,
      bgKey: null,
      bgKind: "url",
      embedUrl: url,
      components: [],
      strokes: [],
    };
    const next = { version: 1 as const, screens: [...screens, screen] };
    commit(next);
    setActiveScreenId(screen.id);
    clearSelection();
    setPanelOpen(true);
    setEmbedMode("operate");
    requestAnimationFrame(() => fitView(next.screens));
    setNotice(
      url
        ? "URL埋め込み画面を追加した。操作で触って、鉛筆ボタンで赤入れ（ペン・ピン・部品配置）、部品選択で既存部品の移動指示ができる。"
        : "URL埋め込み画面を追加した。下の欄にURLを入れて「反映」を押してください。",
    );
  }

  // v28: プリセットURLを新しい画面として追加する（既存画面・本番URLは
  // 置き換えない）。同じURLの画面が既にあればそれを開く。
  function addEmbedPreset(preset: (typeof EMBED_PRESETS)[number]) {
    const existing = docRef.current.screens.find(
      (s) => bgKindOf(s) === "url" && s.embedUrl === preset.url,
    );
    if (existing) {
      setActiveScreenId(existing.id);
      setEmbedMode("operate");
      setNotice(`「${preset.name}」は既にあるので、その画面を開いた。`);
      return;
    }
    const screens = docRef.current.screens;
    const maxX = screens.length ? Math.max(...screens.map((s) => s.x + frameOf(s).w)) : -20;
    const screen: Screen = {
      id: uid(),
      name: preset.name,
      kind: "ipad",
      orientation: "portrait",
      x: maxX + 60,
      y: 40,
      bgKey: null,
      bgKind: "url",
      embedUrl: preset.url,
      components: [],
      strokes: [],
    };
    const next = { version: 1 as const, screens: [...screens, screen] };
    commit(next);
    setActiveScreenId(screen.id);
    clearSelection();
    setPanelOpen(true);
    setEmbedMode("operate");
    requestAnimationFrame(() => fitView(next.screens));
    setNotice(
      `「${preset.name}」を埋め込んだ。部品選択で既存部品をつかむと、部品名とファイル・行番号が要望に自動で付く。`,
    );
  }

  function setScreenBgKind(screen: Screen, kind: BgKind) {
    if (kind === "screenshot" && !screen.bgKey) {
      // No screenshot yet: importing one is the way to get this background.
      updateScreen(screen.id, (s) => ({ ...s, bgKind: "screenshot" }), true);
      fileRef.current?.click();
      return;
    }
    updateScreen(screen.id, (s) => ({ ...s, bgKind: kind }), true);
    if (kind === "url") setEmbedMode("operate");
  }

  function applyEmbedUrl(screen: Screen, raw: string) {
    const url = normalizeEmbedUrl(raw);
    if (!url) {
      setNotice("URLの形が正しくない。https://… の形で入れてください。");
      return;
    }
    setEmbedDraft(url);
    setEmbedSlow((prev) => ({ ...prev, [screen.id]: false }));
    // New URL = new app: drop the old bridge list and any move draft.
    setBridge((prev) => ({ ...prev, [screen.id]: emptyBridge }));
    if (moveDraftRef.current?.screenId === screen.id) cancelMove();
    updateScreen(screen.id, (s) => ({ ...s, bgKind: "url", embedUrl: url }), true);
    setEmbedMode("operate");
    setNotice("URLを埋め込んだ。操作で触って、鉛筆ボタンで赤入れ（ペン・ピン・部品配置）、部品選択で既存部品の移動指示ができる。");
  }

  function deleteScreen(screenId: string) {
    const screen = docRef.current.screens.find((s) => s.id === screenId);
    const next: Doc = {
      version: 1,
      screens: docRef.current.screens
        .filter((s) => s.id !== screenId)
        .map((s) => ({
          ...s,
          components: s.components.map((c) =>
            c.targetScreenId === screenId ? { ...c, targetScreenId: null } : c,
          ),
        })),
    };
    commit(next);
    if (screen?.bgKey) void api.deleteScreenshot({ key: screen.bgKey }).catch(() => undefined);
    if (activeScreenId === screenId) setActiveScreenId(next.screens[0]?.id ?? null);
    clearSelection();
    setDeleteScreenId(null);
  }

  function addComponent(def: (typeof COMP_DEFS)[number]) {
    if (!activeScreen) {
      setNotice("先に画面枠を追加してください。");
      return;
    }
    const f = frameOf(activeScreen);
    const n = activeScreen.components.length;
    const w = def.type === "tabbar" ? f.w : Math.min(def.w, f.w - 32);
    const comp: Comp = {
      id: uid(),
      type: def.type,
      text: def.text,
      x: def.type === "tabbar" ? 0 : Math.max(16, Math.round((f.w - w) / 2) + (n % 4) * 14),
      y:
        def.type === "tabbar"
          ? f.h - def.h
          : Math.min(f.h - def.h - 16, 90 + (n % 6) * 44),
      w,
      h: def.h,
      z: Math.max(0, ...activeScreen.components.map((c) => c.z)) + 1,
      targetScreenId: null,
    };
    updateScreen(activeScreen.id, (s) => ({ ...s, components: [...s.components, comp] }), true);
    selectObjects(activeScreen, [comp.id], []);
    setPanelOpen(true);
    if (bgKindOf(activeScreen) === "url") {
      // Placing parts happens in annotate mode; operate mode touches the app.
      setEmbedMode("annotate");
      setNotice("赤入れにした。部品をドラッグして置きたい場所へ動かせる。");
    }
  }

  // "Move this here": drop an origin marker next to the selected component,
  // linked to it; drag the marker over the control's current spot.
  function addMoveOrigin() {
    if (!activeScreen || !selectedComp || selectedComp.type === "origin") return;
    const f = frameOf(activeScreen);
    const origin: Comp = {
      id: uid(),
      type: "origin",
      text: selectedComp.text.split("\n")[0]?.slice(0, 30) || "今ここ",
      x: Math.max(0, Math.min(f.w - selectedComp.w, selectedComp.x - selectedComp.w - 40)),
      y: selectedComp.y,
      w: selectedComp.w,
      h: selectedComp.h,
      z: Math.max(0, ...activeScreen.components.map((c) => c.z)) + 1,
      targetScreenId: null,
      linkedCompId: selectedComp.id,
    };
    if (origin.x === selectedComp.x) origin.y = Math.max(0, selectedComp.y - selectedComp.h - 40);
    updateScreen(activeScreen.id, (s) => ({ ...s, components: [...s.components, origin] }), true);
    selectObjects(activeScreen, [origin.id], []);
    setPanelOpen(true);
    setNotice("移動元の印を置いた。今その部品がある場所へドラッグすると、矢印で移動先につながる。");
  }

  function patchComp(patch: Partial<Comp>, record = false) {
    if (!activeScreen || !selectedComp) return;
    updateScreen(
      activeScreen.id,
      (s) => ({
        ...s,
        components: s.components.map((c) => (c.id === selectedComp.id ? { ...c, ...patch } : c)),
      }),
      record,
    );
  }

  // ---- オブジェクト panel (Mockup-style): acts on the selected placed
  // component, or on the active 囲み枠 (origin/destination) while picking.
  const objectBox: "origin" | "dest" | null =
    moveDraft && activeBox && moveDraft[activeBox]
      ? activeBox
      : moveDraft?.dest
        ? "dest"
        : moveDraft?.origin
          ? "origin"
          : null;
  const objectLocked = objectBox
    ? objectBox === "origin"
      ? !!moveDraft?.lockedOrigin
      : !!moveDraft?.lockedDest
    : !!selectedComp?.locked;
  // v8 declutter: the panel shows only for placed components / strokes /
  // hand-boxed frames — never while picking an existing (bridge) control.
  const showObjectPanel =
    !panelOpen &&
    ((objectBox !== null && moveDraft?.source === "boxed") ||
      (!moveDraft && selectionCount > 0));
  useEffect(() => {
    if (!showObjectPanel && objectPanelCollapsed) setObjectPanelCollapsed(false);
  }, [showObjectPanel, objectPanelCollapsed]);
  function objectFrame() {
    const screen = objectBox
      ? doc.screens.find((sc) => sc.id === moveDraft?.screenId)
      : activeScreen;
    return screen ? frameOf(screen) : null;
  }
  function objectRect(): Rect | null {
    if (objectBox && moveDraft) return moveDraft[objectBox];
    if (selectedComp) {
      return { x: selectedComp.x, y: selectedComp.y, w: selectedComp.w, h: selectedComp.h };
    }
    return null;
  }
  function applyObjectRect(rect: Rect) {
    if (objectBox && moveDraft) {
      setMoveDraft({ ...moveDraft, [objectBox]: rect });
    } else if (selectedComp) {
      patchComp({ ...rect }, true);
    }
  }
  function alignObject(kind: "left" | "center" | "right" | "top" | "middle" | "bottom") {
    const rect = objectRect();
    const f = objectFrame();
    if (!rect || !f || objectLocked) return;
    const next = { ...rect };
    if (kind === "left") next.x = 0;
    if (kind === "center") next.x = Math.round((f.w - rect.w) / 2);
    if (kind === "right") next.x = f.w - rect.w;
    if (kind === "top") next.y = 0;
    if (kind === "middle") next.y = Math.round((f.h - rect.h) / 2);
    if (kind === "bottom") next.y = f.h - rect.h;
    applyObjectRect(next);
  }
  function zObject(dir: -2 | -1 | 1 | 2) {
    if (objectBox && moveDraft) {
      const other = objectBox === "origin" ? "dest" : "origin";
      setMoveDraft({ ...moveDraft, topBox: dir > 0 ? objectBox : other });
      return;
    }
    if (!activeScreen || !selectedComp) return;
    const zs = activeScreen.components.map((c) => c.z);
    const z =
      dir === 2
        ? Math.max(0, ...zs) + 1
        : dir === -2
          ? Math.min(0, ...zs) - 1
          : selectedComp.z + dir;
    patchComp({ z }, true);
  }
  function duplicateObject() {
    if (selectionCount > 1 && !objectBox) {
      duplicateSelection();
      return;
    }
    const rect = objectRect();
    const f = objectFrame();
    if (!rect || !f) return;
    const copy: Rect = {
      ...rect,
      x: Math.min(f.w - rect.w, rect.x + 24),
      y: Math.min(f.h - rect.h, rect.y + 24),
    };
    if (objectBox && moveDraft) {
      if (objectBox === "origin") {
        // Duplicating the origin box makes its copy the destination.
        setMoveDraft({ ...moveDraft, dest: copy, stage: "done", lockedDest: false });
        setActiveBox("dest");
        setMoveNotice("元の枠を複製して移動先にした。");
      } else {
        setMoveDraft({ ...moveDraft, dest: copy });
      }
      return;
    }
    if (!activeScreen || !selectedComp) return;
    const compCopy: Comp = {
      ...selectedComp,
      id: uid(),
      x: copy.x,
      y: copy.y,
      z: Math.max(0, ...activeScreen.components.map((c) => c.z)) + 1,
      locked: false,
    };
    updateScreen(activeScreen.id, (sc) => ({ ...sc, components: [...sc.components, compCopy] }), true);
    selectObjects(activeScreen, [compCopy.id], []);
  }
  function deleteObject() {
    if (selectionCount > 1 && !objectBox) {
      deleteSelection();
      return;
    }
    if (selectedStrokeIds.length === 1 && selectedCompIds.length === 0 && !objectBox) {
      deleteSelection();
      return;
    }
    if (objectBox && moveDraft) {
      if (objectBox === "origin") {
        setMoveDraft({
          ...moveDraft,
          origin: null,
          dest: null,
          comp: null,
          label: "",
          lockedOrigin: false,
          lockedDest: false,
          members: undefined,
          addingMore: false,
          groupId: undefined,
          stage: moveDraft.fromSelect ? "pick" : "origin",
          source: moveDraft.fromSelect ? "bridge" : "boxed",
        });
        setActiveBox(null);
        setMoveNotice("元の枠を消した。もう一度選ぶ。");
      } else {
        setMoveDraft({ ...moveDraft, dest: null, lockedDest: false, stage: "dest" });
        setActiveBox("origin");
        setMoveNotice("移動先の枠を消した。元の枠をつかんでドラッグするか、移動先をタップする。");
      }
      return;
    }
    if (!activeScreen || !selectedComp) return;
    updateScreen(
      activeScreen.id,
      (sc) => ({
        ...sc,
        components: sc.components
          .filter((c) => c.id !== selectedComp.id)
          .map((c) => (c.linkedCompId === selectedComp.id ? { ...c, linkedCompId: null } : c)),
      }),
      true,
    );
    clearSelection();
  }
  function toggleObjectLock() {
    if (objectBox && moveDraft) {
      if (objectBox === "origin") {
        setMoveDraft({ ...moveDraft, lockedOrigin: !moveDraft.lockedOrigin });
      } else {
        setMoveDraft({ ...moveDraft, lockedDest: !moveDraft.lockedDest });
      }
      return;
    }
    if (selectedComp) patchComp({ locked: !selectedComp.locked }, true);
  }

  async function applyScreenshot(file: Blob) {
    if (!file.type.startsWith("image/")) {
      setNotice("画像ファイルを選んでください。");
      return;
    }
    setNotice("スクリーンショットを取り込んでいる…");
    try {
      const { dataBase64, mimeType } = await fileToDownscaledBase64(file);
      const { key, url } = await api.uploadScreenshot({ dataBase64, mimeType });
      let target = activeScreen;
      if (!target) {
        const screen: Screen = {
          id: uid(),
          name: `iPad縦 ${docRef.current.screens.filter((s) => s.kind === "ipad" && orientationOf(s) === "portrait").length + 1}`,
          kind: "ipad",
          orientation: "portrait",
          x: 40,
          y: 40,
          bgKey: key,
          bgKind: "screenshot",
          embedUrl: null,
          components: [],
          strokes: [],
        };
        const next = { version: 1 as const, screens: [...docRef.current.screens, screen] };
        commit(next);
        setActiveScreenId(screen.id);
        setBgUrls((prev) => ({ ...prev, [screen.id]: url }));
        requestAnimationFrame(() => fitView(next.screens));
        setNotice("新しい画面枠にスクリーンショットを背景として置いた。");
        return;
      }
      const oldKey = target.bgKey;
      updateScreen(target.id, (s) => ({ ...s, bgKey: key, bgKind: "screenshot" }), true);
      setBgUrls((prev) => ({ ...prev, [target.id]: url }));
      if (oldKey) void api.deleteScreenshot({ key: oldKey }).catch(() => undefined);
      setNotice(`「${target.name}」の背景にスクリーンショットを置いた。ペンで赤入れできる。`);
    } catch (err) {
      setNotice(`スクリーンショットを保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Paste a screenshot straight onto the active screen.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      const item = items ? Array.from(items).find((i) => i.type.startsWith("image/")) : undefined;
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        void applyScreenshot(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // A finished move draft, as the placement + labels a feedback row needs.
  function moveFeedbackParts(screen: Screen | null) {
    const draft = moveDraftRef.current;
    if (!screen || !draft || draft.screenId !== screen.id) return null;
    // v16 text/hide/delete are complete at dest stage (no destination).
    const ready = draft.stage === "done" || (draft.stage === "dest" && instrOf(draft).actionType !== "move");
    if (!ready) return null;
    const placements = buildMovePlacements(screen, draft, bridgeNeighbors(screen), false, bridgeRef.current[screen.id]);
    const placement = placements[0];
    if (!placement) return null;
    return { draft, placement, placements };
  }

  // Save the composed move instruction as feedback: target app, URL,
  // screen, component name/id/role, origin % -> destination %, comment
  // and assignee all land on the row (placements kind:"move").
  async function saveMoveFeedback() {
    const draft = moveDraftRef.current;
    const screen = draft ? doc.screens.find((s) => s.id === draft.screenId) : null;
    const parts = moveFeedbackParts(screen ?? null);
    if (!draft || !screen || !parts) {
      setMoveNotice("先に部品と移動先を指定する。");
      return;
    }
    if (moveMembers(draft).some((m) => !m.comp && !m.label.trim())) {
      setMoveNotice("囲んだ部品の名前を入れる（例: 更新ボタン）。");
      return;
    }
    const instr = instrOf(draft);
    if (instr.actionType === "text" && !instr.newText.trim()) {
      setMoveNotice("新しいテキストを入れる（詳細の中）。");
      return;
    }
    const compName = parts.placement.componentName;
    const memberCount = parts.placements.length;
    const memberNames = parts.placements.map((pl) => pl.componentName).join("・");
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: parts.placement.appName || appName || name,
        appUrl: appUrl || parts.placement.appUrl,
        assignee,
        screenId: screen.id,
        screenName: parts.placement.appScreen
          ? `${screen.name} / ${screenStateLabel(parts.placement.appScreen, parts.placement.appState)}`
          : screen.name,
        screenUrl:
          bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : parts.placement.appUrl,
        componentId: parts.placement.componentId || null,
        componentLabel:
          memberCount > 1
            ? `${memberCount}つの部品（${memberNames}）`
            : compName
              ? `${compName}${parts.placement.role ? `（${parts.placement.role}）` : ""}`
              : "",
        pinX: null,
        pinY: null,
        pinFrameW: null,
        pinFrameH: null,
        placements: [...parts.placements, ...buildPlacements(screen, undefined, bridgeNeighbors(screen), bridgeRef.current[screen.id])],
        body:
          moveComment.trim() ||
          (instr.actionType === "text"
            ? `「${compName}」のテキストを「${instr.newText.trim()}」に変えてほしい。`
            : instr.actionType === "hide"
              ? `「${compName}」を非表示にしてほしい。`
              : instr.actionType === "delete"
                ? `「${compName}」を削除してほしい。`
                : memberCount > 1
                  ? `この${memberCount}つ（${memberNames}）をまとめて矢印の先へ動かしてほしい。`
                  : `「${compName}」を矢印の先へ動かしてほしい。`),
      });
      cancelMove();
      if (embedModeRef.current === "select") {
        setEmbedModeState("operate");
        embedModeRef.current = "operate";
      }
      setFeedbackTab("active");
      setNotice(
        `${instr.actionType === "move" ? "移動指示" : "指示"}を要望として保存した（担当 ${ASSIGNEE_LABEL[assignee]}）。チャットで「要望見て」と言えばClaudeが読んで実装する。`,
      );
      invalidateProject();
    } catch (err) {
      setMoveNotice(`要望を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- v14: style-only save + 指示束 --------------------------------
  function resetDraftForNext() {
    const draft = moveDraftRef.current;
    setActiveBox(null);
    setBoxDraftRect(null);
    setMoveComment("");
    setMoveNotice("");
    if (!draft) return;
    if (draft.source === "bridge" || draft.fromSelect) {
      setMoveDraft({
        screenId: draft.screenId,
        source: "bridge",
        stage: "pick",
        comp: null,
        origin: null,
        dest: null,
        label: "",
        fromSelect: true,
      });
      const screen = docRef.current.screens.find((s) => s.id === draft.screenId);
      if (screen) requestBridgeComponents(screen, { invalidate: true });
    } else {
      setMoveDraft({
        screenId: draft.screenId,
        source: "boxed",
        stage: "origin",
        comp: null,
        origin: null,
        dest: null,
        label: "",
      });
    }
  }

  // Style-only instruction (no move): kind:"style" placements with the
  // styleDiff, saved as its own feedback row.
  async function saveStyleFeedback() {
    const draft = moveDraftRef.current;
    const screen = draft ? doc.screens.find((s) => s.id === draft.screenId) : null;
    if (!draft || !screen || !draft.origin || moveMembers(draft).length !== 1) {
      setMoveNotice("先に部品を選ぶ。");
      return;
    }
    if (moveMembers(draft).some((m) => !m.comp && !m.label.trim())) {
      setMoveNotice("囲んだ部品の名前を入れる（例: 更新ボタン）。");
      return;
    }
    const placements = buildMovePlacements(screen, draft, bridgeNeighbors(screen), true, bridgeRef.current[screen.id]);
    const placement = placements[0];
    if (!placement) return;
    if (placement.styleDiff.length === 0) {
      setMoveNotice("見た目の変更がない。幅・高さ・文字・余白・色のどれかを変える。");
      return;
    }
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: placement.appName || appName || name,
        appUrl: appUrl || placement.appUrl,
        assignee,
        screenId: screen.id,
        screenName: placement.appScreen
          ? `${screen.name} / ${screenStateLabel(placement.appScreen, placement.appState)}`
          : screen.name,
        screenUrl: bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : placement.appUrl,
        componentId: placement.componentId ? placement.componentId.slice(0, 80) : null,
        componentLabel: placement.componentName
          ? `${placement.componentName}${placement.role ? `（${placement.role}）` : ""}`
          : "",
        pinX: null,
        pinY: null,
        pinFrameW: null,
        pinFrameH: null,
        placements,
        body:
          moveComment.trim() ||
          `「${placement.componentName}」の見た目を変えてほしい: ${styleDiffSummary(placement.styleDiff)}`,
      });
      cancelMove();
      if (embedModeRef.current === "select") {
        setEmbedModeState("operate");
        embedModeRef.current = "operate";
      }
      setFeedbackTab("active");
      setNotice(`見た目指示を要望として保存した（担当 ${ASSIGNEE_LABEL[assignee]}）。`);
      invalidateProject();
    } catch (err) {
      setMoveNotice(`要望を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function appendBundleItem(screen: Screen, item: BundleItem): boolean {
    if (bundle && bundle.screenId !== screen.id && bundle.items.length > 0) {
      setNotice("指示束は1画面分だけ。先に束を保存するか破棄する。");
      return false;
    }
    setBundle({
      screenId: screen.id,
      items: [...(bundle?.screenId === screen.id ? bundle.items : []), item],
    });
    return true;
  }

  // Add the current move (done) or style trial to the bundle, then go
  // back to picking so the next instruction can be composed.
  function addMoveToBundle(styleOnly = false) {
    const draft = moveDraftRef.current;
    const screen = draft ? doc.screens.find((s) => s.id === draft.screenId) : null;
    const instr = instrOf(draft ?? ({ instr: undefined } as MoveDraft));
    const bundleReady =
      styleOnly || instr.actionType !== "move"
        ? draft?.stage === "dest" || draft?.stage === "done"
        : draft?.stage === "done";
    if (!draft || !screen || !draft.origin || !bundleReady) {
      setMoveNotice(styleOnly || instr.actionType !== "move" ? "先に部品を選ぶ。" : "先に移動先を指定する。");
      return;
    }
    if (instr.actionType === "text" && !instr.newText.trim()) {
      setMoveNotice("新しいテキストを入れる（詳細の中）。");
      return;
    }
    if (moveMembers(draft).some((m) => !m.comp && !m.label.trim())) {
      setMoveNotice("囲んだ部品の名前を入れる（例: 更新ボタン）。");
      return;
    }
    const placements = buildMovePlacements(screen, draft, bridgeNeighbors(screen), styleOnly, bridgeRef.current[screen.id]);
    const first = placements[0];
    if (!first) return;
    if (styleOnly && first.styleDiff.length === 0) {
      setMoveNotice("見た目の変更がない。幅・高さ・文字・余白・色のどれかを変える。");
      return;
    }
    const anchor = styleOnly || instr.actionType !== "move"
      ? draft.origin
      : (draft.dest ?? draft.origin);
    const item: BundleItem = {
      id: uid(),
      kind: styleOnly ? "style" : instr.actionType,
      label: styleOnly
        ? `見た目「${first.componentName}」 ${styleDiffSummary(first.styleDiff)}`
        : instr.actionType === "text"
          ? `テキスト「${first.componentName}」→「${instr.newText.trim()}」`
          : instr.actionType === "hide"
            ? `非表示「${first.componentName}」`
            : instr.actionType === "delete"
              ? `削除「${first.componentName}」`
              : `移動「${placements.map((pl) => pl.componentName).join("・")}」`,
      placements,
      x: anchor.x + anchor.w / 2,
      y: anchor.y + anchor.h / 2,
    };
    if (!appendBundleItem(screen, item)) return;
    resetDraftForNext();
    setNotice(`指示束に追加した（${(bundle?.items.length ?? 0) + 1}件目）。続けて次の指示を作れる。`);
  }

  function addPlacedToBundle() {
    const screen = activeScreen;
    if (!screen || screen.components.length === 0) return;
    const only =
      selectedCompIds.length > 0 ? new Set(selectedCompIds) : undefined;
    const placements = buildPlacements(screen, only, bridgeNeighbors(screen), bridgeRef.current[screen.id]);
    const first = placements[0];
    if (!first) return;
    const item: BundleItem = {
      id: uid(),
      kind: "placed",
      label: `配置 ${placements.map((pl) => pl.label).join("・")}`,
      placements,
      x: first.x + first.w / 2,
      y: first.y + first.h / 2,
    };
    if (appendBundleItem(screen, item)) {
      setNotice(`置いた部品を指示束に追加した（${(bundle?.items.length ?? 0) + 1}件目）。`);
    }
  }

  function addPinToBundle() {
    if (!pendingPin) return;
    const screen = doc.screens.find((s) => s.id === pendingPin.screenId);
    if (!screen) return;
    const placement = buildPinPlacement(screen, pendingPin, feedbackText.trim());
    const item: BundleItem = {
      id: uid(),
      kind: "pin",
      label: `ピン${pendingPin.appScreen ? `（${screenStateLabel(pendingPin.appScreen, pendingPin.appState)}）` : ""}${feedbackText.trim() ? `「${feedbackText.trim().slice(0, 40)}」` : ""}`,
      placements: [placement],
      x: pendingPin.x,
      y: pendingPin.y,
    };
    if (appendBundleItem(screen, item)) {
      setPendingPin(null);
      setNotice(`ピンを指示束に追加した（${(bundle?.items.length ?? 0) + 1}件目）。`);
    }
  }

  // Save the whole bundle as ONE feedback row: placements stamped with
  // bundleId / bundleIndex (marker number) / bundleSize, body carries
  // the numbered list plus the user's comment.
  async function saveBundle() {
    if (!bundle || bundle.items.length === 0) return;
    const screen = doc.screens.find((s) => s.id === bundle.screenId);
    if (!screen) {
      setNotice("束の画面がもうない。");
      return;
    }
    const bundleId = uid();
    const placements = bundle.items.flatMap((item, i) =>
      item.placements.map((pl) => ({
        ...pl,
        bundleId,
        bundleIndex: i + 1,
        bundleSize: bundle.items.length,
      })),
    );
    const first = placements[0];
    const numbered = bundle.items
      .map((item, i) => `${i + 1}. ${item.label}`)
      .join("\n");
    const detail = placementSummary({ placements } as unknown as Feedback);
    // v19: the bundle's app screen (first instruction that recorded
    // one) rides on the row's screenName too.
    const bundleFirst = placements.find((pl) => pl.appScreen);
    const bundleAppScreen = bundleFirst
      ? screenStateLabel(bundleFirst.appScreen, bundleFirst.appState)
      : "";
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: first?.appName || appName || name,
        appUrl: appUrl || first?.appUrl || "",
        assignee,
        screenId: screen.id,
        screenName: bundleAppScreen ? `${screen.name} / ${bundleAppScreen}` : screen.name,
        screenUrl: bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : "",
        componentId: null,
        componentLabel: `指示束 ${bundle.items.length}件`,
        pinX: null,
        pinY: null,
        pinFrameW: null,
        pinFrameH: null,
        placements,
        body: [
          `指示束（${bundle.items.length}件）:\n${numbered}`,
          detail ? `詳細: ${detail}` : "",
          feedbackText.trim(),
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 4000),
      });
      setBundle(null);
      setFeedbackText("");
      setFeedbackTab("active");
      setNotice(
        `指示束${bundle.items.length}件を1件の要望として保存した（担当 ${ASSIGNEE_LABEL[assignee]}）。`,
      );
      invalidateProject();
    } catch (err) {
      setNotice(`指示束を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- v16 AI投入パッケージ -------------------------------------------
  async function copyTextToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  function openBundlePackage() {
    if (!bundle || bundle.items.length === 0) return;
    const screen = doc.screens.find((sc) => sc.id === bundle.screenId);
    if (!screen) return;
    const placements = bundle.items.flatMap((item, i) =>
      item.placements.map((pl) => ({ ...pl, bundleIndex: i + 1, bundleSize: bundle.items.length })),
    );
    setPackageView({
      screenId: screen.id,
      placements,
      markers: bundle.items.map((item) => ({ x: item.x, y: item.y })),
      text: bundlePackageText({
        appName: placements[0]?.appName || appName || name,
        url: bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : appUrl,
        screen,
        placements,
        labels: bundle.items.map((item) => item.label),
      }),
    });
  }

  function openSavedBundlePackage(f: Feedback) {
    const screen = doc.screens.find((sc) => sc.id === f.screenId);
    if (!screen) {
      setNotice("その画面はもうない。");
      return;
    }
    const placements = f.placements as Placement[];
    setPackageView({
      screenId: screen.id,
      placements,
      text: bundlePackageText({
        appName: f.appName || appName || name,
        url: f.screenUrl || f.appUrl || appUrl,
        screen,
        placements,
      }),
    });
  }

  async function packageImageBlob(): Promise<Blob | null> {
    if (!packageView) return null;
    const screen = doc.screens.find((sc) => sc.id === packageView.screenId);
    if (!screen) return null;
    return renderScreenPng(
      screen,
      bgUrls[screen.id],
      bundleOverlay(packageView.placements, packageView.markers),
      bridgeRef.current[screen.id]?.appScreen ?? "",
      bridgeRef.current[screen.id]?.appState ?? null,
    );
  }

  // ---- v16 照合パッチを要望に残す --------------------------------------
  async function saveVerifyPatch(fb: Feedback) {
    const screen = doc.screens.find((sc) => sc.id === fb.screenId);
    if (!screen) return;
    const info = bridgeRef.current[screen.id] ?? emptyBridge;
    const patch = verifyPatchText(fb, screen, info);
    if (!patch.text) {
      setNotice("ズレはない。パッチは不要。");
      return;
    }
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: fb.appName || appName || name,
        appUrl: fb.appUrl || appUrl,
        assignee: fb.assignee,
        screenId: screen.id,
        screenName: fb.screenName || screen.name,
        screenUrl: fb.screenUrl,
        componentId: null,
        componentLabel: `照合パッチ ${patch.offCount}件`,
        pinX: null,
        pinY: null,
        pinFrameW: null,
        pinFrameH: null,
        placements: fb.placements.filter((pl) => pl.kind === "move" || pl.kind === "style") as Placement[],
        body: patch.text.slice(0, 4000),
      });
      setNotice("照合パッチを要望として保存した。");
      invalidateProject();
    } catch (err) {
      setNotice(`照合パッチを保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function submitFeedback() {
    const pinScreen = pendingPin ? doc.screens.find((s) => s.id === pendingPin.screenId) : null;
    const screen = pinScreen ?? activeScreen;
    const moveParts = moveFeedbackParts(screen);
    if (!feedbackText.trim() && !moveParts) {
      setNotice("要望を書いてください。");
      return;
    }
    if (moveParts && moveMembers(moveParts.draft).some((m) => !m.comp && !m.label.trim())) {
      setNotice("囲んだ部品の名前を入れてください（例: 更新ボタン）。");
      return;
    }
    // v19: a standalone pin saves its placement too (app screen +
    // scroll from tap time), and the row's screenName names the app
    // screen whether it came from a move, a pin, or the current embed.
    const pinPlacement =
      pendingPin && screen
        ? buildPinPlacement(screen, pendingPin, feedbackText.trim())
        : null;
    const rowAppScreen =
      moveParts?.placement.appScreen ||
      pendingPin?.appScreen ||
      (screen ? freshAppScreen(bridgeRef.current[screen.id]) : "");
    const rowAppState =
      moveParts?.placement.appState ??
      pendingPin?.appState ??
      (screen ? freshAppState(bridgeRef.current[screen.id]) : null);
    try {
      await api.createFeedback({
        projectId: id,
        projectName: name,
        appName: moveParts?.placement.appName || pendingPin?.appName || appName || name,
        appUrl: appUrl || moveParts?.placement.appUrl || pendingPin?.appUrl || "",
        assignee,
        screenId: screen?.id ?? null,
        screenName: rowAppScreen
          ? `${screen?.name ?? ""} / ${screenStateLabel(rowAppScreen, rowAppState)}`
          : (screen?.name ?? ""),
        screenUrl: screen && bgKindOf(screen) === "url" ? (screen.embedUrl ?? "") : "",
        componentId: moveParts?.placement.componentId || selectedComp?.id || null,
        componentLabel: moveParts
          ? `${moveParts.placement.componentName}${moveParts.placement.role ? `（${moveParts.placement.role}）` : ""}`
          : selectedComp
            ? compLabel(selectedComp)
            : pendingPin?.appScreen
              ? `ピン（${screenStateLabel(pendingPin.appScreen, pendingPin.appState)}）`
              : "",
        pinX: pendingPin?.x ?? null,
        pinY: pendingPin?.y ?? null,
        pinFrameW: pendingPin && screen ? frameOf(screen).w : null,
        pinFrameH: pendingPin && screen ? frameOf(screen).h : null,
        placements: screen
          ? [
              ...(moveParts ? moveParts.placements : []),
              ...(pinPlacement ? [pinPlacement] : []),
              ...buildPlacements(screen, undefined, bridgeNeighbors(screen), bridgeRef.current[screen.id]),
            ]
          : [],
        body:
          feedbackText.trim() ||
          `「${moveParts?.placement.componentName ?? ""}」を矢印の先へ動かしてほしい。`,
      });
      setFeedbackText("");
      setPendingPin(null);
      if (moveParts) cancelMove();
      setFeedbackTab("active");
      setNotice("要望を保存した。チャットで「要望見て」と言えばClaudeが読む。");
      invalidateProject();
    } catch (err) {
      setNotice(`要望を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function changeFeedbackStatus(f: Feedback, status: FeedbackStatus) {
    try {
      await api.updateFeedback({ id: f.id, status });
      invalidateProject();
    } catch (err) {
      setNotice(`状態を変えられませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function removeFeedback(f: Feedback) {
    try {
      await api.deleteFeedback({ id: f.id });
      invalidateProject();
    } catch (err) {
      setNotice(`要望を削除できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // v22 場所を見る: centre the feedback's screen frame, then either ask
  // the embed to go to the saved app screen (marks only after its ok
  // answer) or, when no screen name was saved / the frame is not a URL
  // embed, show the marks alone with a short note.
  function focusFeedback(f: Feedback) {
    const screen = docRef.current.screens.find((s) => s.id === f.screenId);
    if (!screen) {
      setNotice("その画面はもうない。");
      return;
    }
    clearNavigatePending();
    setVerifyFeedbackId(null);
    setActiveScreenId(screen.id);
    setFeedbackOpen(false);
    // Viewing the place is 操作 work: leave 部品選択 (and its draft) so
    // the guidance pill does not cover the marks and the embed is
    // touchable once it arrives.
    if (embedModeRef.current === "select") {
      setEmbedModeState("operate");
      embedModeRef.current = "operate";
      if (moveDraftRef.current?.source === "bridge" || moveDraftRef.current?.fromSelect) {
        setActiveBox(null);
        setMoveDraft(null);
        setBoxDraftRect(null);
        clearHoverFrame();
        setMoveNotice("");
      }
    }
    const el = canvasRef.current;
    if (el) {
      const scale = Math.max(viewRef.current.scale, 0.5);
      const marks = placeMarksOf(f, screen);
      const fr = frameOf(screen);
      const cx =
        screen.x +
        (marks.length
          ? marks.reduce((sum, m) => sum + m.rect.x + m.rect.w / 2, 0) / marks.length
          : fr.w / 2);
      const cy =
        screen.y +
        (marks.length
          ? marks.reduce((sum, m) => sum + m.rect.y + m.rect.h / 2, 0) / marks.length
          : fr.h / 2);
      setView({ scale, tx: el.clientWidth / 2 - cx * scale, ty: el.clientHeight / 2 - cy * scale });
    }
    const target = placeTargetOf(f);
    if (bgKindOf(screen) !== "url" || !screen.embedUrl) {
      setPlaceView({
        feedbackId: f.id,
        screenId: screen.id,
        appScreen: target.appScreen,
        status: "marks",
        message: target.appScreen
          ? `印だけ表示する（${screenStateLabel(target.appScreen, target.appState)}の要望）`
          : "画面名が保存されていない要望なので、印だけ表示する",
      });
      return;
    }
    if (!target.appScreen) {
      setPlaceView({
        feedbackId: f.id,
        screenId: screen.id,
        appScreen: "",
        status: "marks",
        message: "画面名が保存されていない要望なので、印だけ表示する",
      });
      return;
    }
    setPlaceView({
      feedbackId: f.id,
      screenId: screen.id,
      appScreen: target.appScreen,
      status: "waiting",
      message: `「${screenStateLabel(target.appScreen, target.appState)}」へ移動中…`,
    });
    const requestId = uid();
    navigatePendingRef.current = {
      requestId,
      screenId: screen.id,
      feedbackId: f.id,
      appScreen: target.appScreen,
      appState: target.appState,
      scrollX: target.scrollX,
      scrollY: target.scrollY,
      sends: 0,
      sentAt: 0,
      // Overall cap from the tap (covers a slow embed load queueing the
      // request); a send's own no-answer timeout is shorter.
      deadlineTimer: window.setTimeout(() => {
        if (navigatePendingRef.current?.requestId !== requestId) return;
        failNavigate(f.id, "このアプリはまだ場所へ飛べない");
      }, 12000),
      sendTimers: [],
    };
    // Send now only once the embed is up (bridge ready seen, or the
    // iframe already loaded); otherwise queue for its ready/load flush.
    const loadKey = `${screen.id}|${screen.embedUrl}|${embedNonce[screen.id] ?? 0}`;
    if (bridgeRef.current[screen.id]?.readySeen || embedLoadedRef.current.has(loadKey)) {
      sendNavigate();
    }
  }

  // v22: 場所を見る pressed on the home feedback list opens the project
  // with the row id; show its place once, after load.
  const initialPlaceDoneRef = useRef(false);
  useEffect(() => {
    if (!loaded || initialPlaceDoneRef.current || !initialPlaceFeedbackId) return;
    initialPlaceDoneRef.current = true;
    const fb = feedbackList.find((x) => x.id === initialPlaceFeedbackId);
    if (fb) focusFeedback(fb);
    else setNotice("その要望は見つからない。");
    // focusFeedback reads refs/current state; the guard makes this once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, feedbackList, initialPlaceFeedbackId]);

  const [metaDraft, setMetaDraft] = useState({ appName: "", appUrl: "", assignee: "main" as Assignee });
  async function saveMeta() {
    try {
      await api.updateProjectMeta({
        id,
        name: name.trim() || "無題",
        appName: metaDraft.appName.trim(),
        appUrl: metaDraft.appUrl.trim(),
        assignee: metaDraft.assignee,
      });
      setAppName(metaDraft.appName.trim() || name);
      setAppUrl(metaDraft.appUrl.trim());
      setAssignee(metaDraft.assignee);
      setSettingsOpen(false);
      setNotice("対象アプリの設定を保存した。");
      invalidateProject();
    } catch (err) {
      setNotice(`設定を保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (query.isPending || !loaded) {
    return (
      <div className="flex items-center justify-center bg-[#0f172a] text-[#94a3b8]" style={{ height: EDITOR_HEIGHT }}>
        {query.error ? (
          <div className="px-4 text-center">
            <p className="text-[#fda4af]">プロジェクトを読み込めませんでした。</p>
            <button type="button" onClick={onBack} className={`${btn} mt-4`}>
              一覧へ戻る
            </button>
          </div>
        ) : (
          <p>読み込み中…</p>
        )}
      </div>
    );
  }

  const pinFeedback = activeFeedback.filter((f) => f.pinX !== null && f.pinY !== null && f.screenId);
  const protoScreen = prototype ? doc.screens.find((s) => s.id === prototype.screenId) : null;

  return (
    <div className="flex min-h-0 flex-col bg-[#0f172a] text-[#e2e8f0]" style={{ height: EDITOR_HEIGHT }}>
      {/* top bar: one row only; everything else lives in menus / floating panels */}
      <header className="relative z-40 border-b border-[#1e293b] bg-[#16213a] px-1.5 pb-1.5 pt-safe sm:px-3">
        <div className="flex flex-nowrap items-center gap-1 pt-1.5 sm:gap-1.5">
          <button type="button" onClick={onBack} className="rounded-lg bg-[#1e293b] px-1.5 py-1.5 text-[13px] font-medium text-[#e2e8f0] disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm" aria-label="プロジェクト一覧へ戻る">
            ←<span className="hidden sm:inline"> 一覧</span>
          </button>
          <input
            aria-label="プロジェクト名"
            value={name}
            onChange={(e) => setName(e.target.value)}
            {...FIELDS.saveProject.name}
            className="hidden min-w-[36px] flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-1.5 text-base font-bold text-white focus:border-[#334155] focus:bg-[#0f172a] min-[520px]:block sm:text-lg"
          />
          <span className="flex-1 min-[520px]:hidden" aria-hidden />
          <span className="hidden shrink-0 rounded-full bg-[#1e293b] px-2 py-0.5 font-mono text-xs text-[#94a3b8] sm:inline">v28</span>
          <span className="hidden shrink-0 text-xs text-[#94a3b8] md:inline" role="status">
            {saveState === "saving" && "保存中…"}
            {saveState === "saved" && "保存済み"}
            {saveState === "idle" && "自動保存"}
          </span>
          {saveState === "error" && (
            <button type="button" onClick={() => void saveNow()} className="shrink-0 rounded-lg bg-[#e11d48] px-2 py-1.5 text-xs font-semibold text-white" title={saveError}>
              保存失敗・再試行
            </button>
          )}
          {/* v14 pen tools in the top bar (was a floating pencil case):
              ペン/消しゴム/黒・赤/太さ/元に戻す・やり直す, one row;
              colour+width fold behind a toggle on phone widths.
              Disabled (dimmed) while picking an existing control. */}
          <div
            className={`flex shrink-0 items-center gap-1 ${selecting ? "opacity-40" : ""}`}
            role="group"
            aria-label="ペン"
          >
            {(
              [
                { tool: "pen" as Tool, label: "ペン", active: "bg-[#2563eb]" },
                { tool: "eraser" as Tool, label: "消しゴム", active: "bg-[#e11d48]" },
              ]
            ).map((t) => {
              // v21: the pencil is the way into 赤入れ (writing mode) —
              // the toggle no longer offers it. Pressing the active
              // pencil/eraser again leaves writing mode for 操作;
              // 操作 / 部品選択 in the toggle leave it too. On
              // non-embed screens the pen always draws, so the tool
              // stays lit there regardless of embedMode.
              const lit =
                tool === t.tool &&
                (embedMode === "annotate" ||
                  !activeScreen ||
                  bgKindOf(activeScreen) !== "url");
              return (
                <button
                  key={t.tool}
                  type="button"
                  disabled={selecting}
                  aria-pressed={lit}
                  aria-label={t.label}
                  title={
                    t.tool === "pen"
                      ? "ペンで赤入れ（もう一度押すと操作に戻る）"
                      : "消しゴム（もう一度押すと操作に戻る）"
                  }
                  onClick={() => {
                    if (embedMode === "annotate" && tool === t.tool) {
                      setEmbedMode("operate");
                    } else {
                      setTool(t.tool);
                      setEmbedMode("annotate");
                    }
                  }}
                  className={`whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-semibold text-white sm:px-2.5 sm:text-sm ${
                    lit ? t.active : "bg-[#1e293b] text-[#cbd5e1]"
                  }`}
                >
                  {t.tool === "pen" ? "✎" : "消"}
                  <span className="hidden lg:inline"> {t.label}</span>
                </button>
              );
            })}
            <div className="hidden items-center gap-1 sm:flex" role="group" aria-label="色">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  disabled={selecting}
                  aria-label={`色 ${c.name}`}
                  aria-pressed={color === c.value}
                  onClick={() => {
                    setColor(c.value);
                    if (tool === "eraser") setTool("pen");
                  }}
                  className={`h-6 w-6 min-h-0 min-w-0 shrink-0 rounded-full border-2 ${color === c.value ? "border-white" : "border-[#475569]"}`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
            <div className="hidden gap-1 md:flex" role="group" aria-label="太さ">
              {WIDTHS.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  disabled={selecting}
                  aria-label={`太さ ${WIDTH_LABELS[i]}`}
                  aria-pressed={widthIdx === i}
                  onClick={() => setWidthIdx(i)}
                  className={`flex h-8 w-7 items-center justify-center rounded-lg ${
                    widthIdx === i ? "bg-[#2563eb]" : "bg-[#1e293b]"
                  }`}
                >
                  <span
                    className="block rounded-full bg-white"
                    style={{ width: Math.min(16, w + 3), height: Math.min(16, w + 3) }}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={selecting}
              aria-label="色と太さ"
              aria-expanded={penOptionsOpen}
              onClick={() => setPenOptionsOpen((v) => !v)}
              className="flex items-center gap-0.5 rounded-lg bg-[#1e293b] px-1 py-1.5 md:hidden"
            >
              <span
                className="block h-4 w-4 rounded-full border border-[#475569]"
                style={{ backgroundColor: color }}
              />
              <span
                className="block rounded-full bg-white"
                style={{
                  width: Math.min(14, (WIDTHS[widthIdx] ?? 5) + 3),
                  height: Math.min(14, (WIDTHS[widthIdx] ?? 5) + 3),
                }}
              />
              <span className="text-[10px] text-[#94a3b8]">▾</span>
            </button>
            <button
              type="button"
              disabled={selecting || histLen.past === 0}
              onClick={undo}
              className="hidden h-8 w-7 items-center justify-center rounded-lg bg-[#1e293b] text-sm text-[#e2e8f0] disabled:opacity-40 sm:flex"
              aria-label="元に戻す"
              title="Undo"
            >
              ↩
            </button>
            <button
              type="button"
              disabled={selecting || histLen.future === 0}
              onClick={redo}
              className="hidden h-8 w-7 items-center justify-center rounded-lg bg-[#1e293b] text-sm text-[#e2e8f0] disabled:opacity-40 sm:flex"
              aria-label="やり直す"
              title="Redo"
            >
              ↪
            </button>
          </div>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen === "add"}
            onClick={() => setMenuOpen(menuOpen === "add" ? null : "add")}
            className={menuOpen === "add" ? "rounded-lg bg-[#2563eb] px-1.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm" : "rounded-lg bg-[#1e293b] px-1.5 py-1.5 text-[13px] font-medium text-[#e2e8f0] disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm"}
          >
            <span className="sm:hidden">＋画面</span>
            <span className="hidden sm:inline">画面追加 ▾</span>
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen === "parts"}
            onClick={() => setMenuOpen(menuOpen === "parts" ? null : "parts")}
            className={menuOpen === "parts" ? "rounded-lg bg-[#2563eb] px-1.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm" : "rounded-lg bg-[#1e293b] px-1.5 py-1.5 text-[13px] font-medium text-[#e2e8f0] disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm"}
          >
            部品
          </button>
          <button
            type="button"
            disabled={doc.screens.length === 0}
            onClick={() => {
              const first = activeScreen ?? doc.screens[0];
              if (first) setPrototype({ screenId: first.id, stack: [] });
            }}
            className="rounded-lg bg-[#1e293b] px-1.5 py-1.5 text-[13px] font-medium text-[#e2e8f0] disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm"
          >
            試作
          </button>
          <button
            type="button"
            onClick={() => setFeedbackOpen(true)}
            className="relative shrink-0 rounded-lg bg-[#e11d48] px-2 py-1.5 text-[13px] font-semibold text-white sm:px-2.5 sm:text-sm"
          >
            要望
            {activeFeedback.length > 0 && (
              <span className="ml-1 rounded-full bg-white px-1.5 text-xs font-bold text-[#e11d48]">
                {activeFeedback.length}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label="その他のメニュー"
            aria-haspopup="menu"
            aria-expanded={menuOpen === "more"}
            onClick={() => setMenuOpen(menuOpen === "more" ? null : "more")}
            className={menuOpen === "more" ? "rounded-lg bg-[#2563eb] px-1.5 py-1.5 text-base font-semibold leading-none text-white disabled:opacity-40 shrink-0 sm:px-2.5" : "rounded-lg bg-[#1e293b] px-1.5 py-1.5 text-[13px] font-medium text-[#e2e8f0] disabled:opacity-40 shrink-0 sm:px-2.5 sm:text-sm text-base leading-none"}
          >
            …
          </button>
        </div>
        {penOptionsOpen && !selecting && (
          <div
            className="absolute right-2 top-full z-40 mt-1.5 flex items-center gap-3 rounded-2xl border border-[#334155] bg-[#16213a] px-3 py-2 shadow-2xl md:hidden"
            role="group"
            aria-label="色と太さ"
          >
            <div className="flex items-center gap-1.5" role="group" aria-label="色">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={`色 ${c.name}`}
                  aria-pressed={color === c.value}
                  onClick={() => {
                    setColor(c.value);
                    if (tool === "eraser") setTool("pen");
                  }}
                  className={`h-8 w-8 min-h-0 min-w-0 shrink-0 rounded-full border-2 ${color === c.value ? "border-white" : "border-[#475569]"}`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
            <div className="flex gap-1" role="group" aria-label="太さ">
              {WIDTHS.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  aria-label={`太さ ${WIDTH_LABELS[i]}`}
                  aria-pressed={widthIdx === i}
                  onClick={() => setWidthIdx(i)}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    widthIdx === i ? "bg-[#2563eb]" : "bg-[#1e293b]"
                  }`}
                >
                  <span
                    className="block rounded-full bg-white"
                    style={{ width: Math.min(16, w + 3), height: Math.min(16, w + 3) }}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={histLen.past === 0}
              onClick={undo}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1e293b] text-sm text-[#e2e8f0] disabled:opacity-40 sm:hidden"
              aria-label="元に戻す"
              title="Undo"
            >
              ↩
            </button>
            <button
              type="button"
              disabled={histLen.future === 0}
              onClick={redo}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1e293b] text-sm text-[#e2e8f0] disabled:opacity-40 sm:hidden"
              aria-label="やり直す"
              title="Redo"
            >
              ↪
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="スクリーンショット画像ファイル"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void applyScreenshot(f);
            e.target.value = "";
          }}
        />
        {menuOpen && (
          <button
            type="button"
            aria-label="メニューを閉じる"
            className="fixed inset-0 z-30 cursor-default bg-transparent"
            onClick={() => setMenuOpen(null)}
          />
        )}
        {menuOpen === "add" && (
          <div role="menu" aria-label="画面追加" className="absolute right-2 top-full z-40 mt-1.5 w-64 max-w-[92vw] rounded-2xl border border-[#334155] bg-[#16213a] p-1.5 shadow-2xl">
            {(Object.keys(FRAME) as ScreenKind[]).flatMap((kind) =>
              (["portrait", "landscape"] as Orientation[]).map((orientation) => (
                <button key={`${kind}-${orientation}`} type="button" role="menuitem" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40" onClick={() => { setMenuOpen(null); addScreen(kind, orientation); }}>
                  {FRAME[kind].label}{orientation === "landscape" ? "横" : "縦"}枠を追加
                  <span className="font-mono text-xs text-[#94a3b8]">
                    {FRAME[kind][orientation].w}×{FRAME[kind][orientation].h}
                  </span>
                </button>
              )),
            )}
            <button type="button" role="menuitem" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40" onClick={() => { setMenuOpen(null); addEmbedScreen(); }}>
              URL埋め込み画面を追加
            </button>
            <button type="button" role="menuitem" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40" onClick={() => { setMenuOpen(null); fileRef.current?.click(); }}>
              スクショを取り込む
            </button>
          </div>
        )}
        {menuOpen === "parts" && (
          <div role="menu" aria-label="UI部品パレット" className="absolute right-2 top-full z-40 mt-1.5 w-64 max-w-[92vw] rounded-2xl border border-[#334155] bg-[#16213a] p-1.5 shadow-2xl">
            <p className="px-3 pb-1 pt-2 text-xs text-[#64748b]">
              {activeScreen
                ? `「${activeScreen.name}」に追加される。スクショ・URL埋め込みの上にも置ける`
                : "先に画面枠を追加する"}
            </p>
            {clipboard && (
              <button
                type="button"
                role="menuitem"
                className="mb-1.5 w-full rounded-lg bg-[#2563eb] px-3 py-2 text-left text-sm font-semibold text-white disabled:opacity-40"
                disabled={!activeScreen}
                onClick={() => {
                  setMenuOpen(null);
                  pasteClipboard();
                }}
              >
                貼り付け（{clipboard.label}）
                {activeScreen ? `→「${activeScreen.name}」` : ""}
              </button>
            )}
            <div className="grid grid-cols-2 gap-1">
              {COMP_DEFS.map((def) => (
                <button
                  key={def.type}
                  type="button"
                  role="menuitem"
                  className="rounded-lg bg-[#0f172a] px-3 py-2 text-sm text-[#e2e8f0] disabled:opacity-40"
                  disabled={!activeScreen}
                  onClick={() => { setMenuOpen(null); addComponent(def); }}
                >
                  {def.label}
                </button>
              ))}
            </div>
            {savedParts.length > 0 && (
              <>
                <p className="px-3 pb-1 pt-2.5 text-xs text-[#64748b]">
                  保存した部品（別の画面にも置ける）
                </p>
                <ul className="max-h-56 space-y-1 overflow-y-auto">
                  {savedParts.map((part) => (
                    <li key={part.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        role="menuitem"
                        className="min-w-0 flex-1 truncate rounded-lg bg-[#0f172a] px-3 py-2 text-left text-sm text-[#e2e8f0] disabled:opacity-40"
                        disabled={!activeScreen}
                        onClick={() => {
                          setMenuOpen(null);
                          placeSavedPart(part);
                        }}
                      >
                        {part.name}
                        {part.appName ? (
                          <span className="text-xs text-[#94a3b8]"> ・ {part.appName}</span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        aria-label={`保存部品「${part.name}」を削除`}
                        className="shrink-0 rounded-lg bg-[#0f172a] px-2 py-2 text-sm text-[#fda4af]"
                        onClick={() =>
                          void api
                            .deleteSavedPart({ id: part.id })
                            .then(() =>
                              queryClient.invalidateQueries({ queryKey: ["savedParts"] }),
                            )
                            .catch((err: unknown) =>
                              setNotice(
                                `削除できませんでした: ${err instanceof Error ? err.message : String(err)}`,
                              ),
                            )
                        }
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {menuOpen === "more" && (
          <div role="menu" aria-label="その他のメニュー" className="absolute right-2 top-full z-40 mt-1.5 w-64 max-w-[92vw] rounded-2xl border border-[#334155] bg-[#16213a] p-1.5 shadow-2xl">
            <p className="px-3 pb-1 pt-2 text-xs leading-relaxed text-[#94a3b8]">
              対象: {appName || name} ・ 担当 {ASSIGNEE_LABEL[assignee]}
              {appUrl && (
                <>
                  <br />
                  <a href={appUrl} target="_blank" rel="noreferrer" className="break-all text-[#93c5fd] underline">
                    {appUrl}
                  </a>
                </>
              )}
            </p>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              disabled={!activeScreen}
              onClick={() => { setMenuOpen(null); setPanelOpen(true); }}
            >
              {selectedComp ? "部品設定を開く" : "画面設定を開く"}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(null);
                setMetaDraft({ appName, appUrl, assignee });
                setSettingsOpen(true);
              }}
            >
              対象アプリ設定
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(null);
                download(
                  `${name}.mockup.json`,
                  new Blob([JSON.stringify({ name, appName, appUrl, assignee, data: doc }, null, 2)], {
                    type: "application/json",
                  }),
                );
              }}
            >
              JSON書き出し
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              disabled={!activeScreen}
              onClick={() => {
                setMenuOpen(null);
                if (activeScreen) {
                  const isEmbed = bgKindOf(activeScreen) === "url";
                  void exportScreenPng(
                    activeScreen,
                    bgKindOf(activeScreen) === "screenshot" ? bgUrls[activeScreen.id] : undefined,
                    name,
                    bridge[activeScreen.id]?.appScreen ?? "",
                    bridge[activeScreen.id]?.appState ?? null,
                  )
                    .then(() => {
                      if (isEmbed) setNotice("PNGを書き出した。埋め込みの中身はPNGに入らない（線と部品だけ）。");
                    })
                    .catch((err: unknown) =>
                      setNotice(`PNGを書き出せませんでした: ${err instanceof Error ? err.message : String(err)}`),
                    );
                }
              }}
            >
              PNG書き出し
            </button>
            <button type="button" role="menuitem" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40" onClick={() => { setMenuOpen(null); fitView(doc.screens); }}>
              全体表示
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              onClick={() => setView({ ...viewRef.current, scale: Math.min(3, viewRef.current.scale * 1.25) })}
            >
              拡大<span className="font-mono text-xs text-[#94a3b8]">{Math.round(view.scale * 100)}%</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e2e8f0] hover:bg-[#1e293b] disabled:opacity-40"
              onClick={() => setView({ ...viewRef.current, scale: Math.max(0.06, viewRef.current.scale / 1.25) })}
            >
              縮小<span className="font-mono text-xs text-[#94a3b8]">{Math.round(view.scale * 100)}%</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#fda4af] hover:bg-[#1e293b] disabled:opacity-40"
              disabled={!activeScreen}
              onClick={() => {
                setMenuOpen(null);
                if (activeScreen) setDeleteScreenId(activeScreen.id);
              }}
            >
              画面を削除
            </button>
          </div>
        )}
      </header>

      {/* canvas */}
      <div
        ref={canvasRef}
        role="application"
        aria-label="キャンバス。Apple Pencilで描画、指で移動と拡大縮小"
        data-dragging={dragActive ? "true" : undefined}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden ${
          dragVisual ? "cursor-grabbing" : ""
        }`}
        style={{
          backgroundImage: "radial-gradient(circle, #1e293b 1.2px, transparent 1.2px)",
          backgroundSize: "26px 26px",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e)}
        onPointerCancel={(e) => endPointer(e, true)}
        onWheel={(e) => {
          const rect = canvasRef.current?.getBoundingClientRect();
          const v = viewRef.current;
          const scale = Math.min(3, Math.max(0.06, v.scale * Math.exp(-e.deltaY * 0.0015)));
          const anchorX = (e.clientX - (rect?.left ?? 0) - v.tx) / v.scale;
          const anchorY = (e.clientY - (rect?.top ?? 0) - v.ty) / v.scale;
          setView({
            scale,
            tx: e.clientX - (rect?.left ?? 0) - anchorX * scale,
            ty: e.clientY - (rect?.top ?? 0) - anchorY * scale,
          });
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          ref={(el) => {
            worldRef.current = el;
            // Re-apply an in-flight pan/pinch transform after any
            // re-render (the drag writes it directly, not via state).
            const g = gestureRef.current;
            if (el && g?.kind === "pan" && g.moved) {
              el.style.transform = `translate(${g.curTx}px, ${g.curTy}px) scale(${viewRef.current.scale})`;
            } else if (el && g?.kind === "pinch") {
              el.style.transform = `translate(${g.curView.tx}px, ${g.curView.ty}px) scale(${g.curView.scale})`;
            }
          }}
          className="absolute left-0 top-0 will-change-transform"
          style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`, transformOrigin: "0 0" }}
        >
          {doc.screens.map((screen) => {
            const f = frameOf(screen);
            const isActive = screen.id === activeScreenId;
            // v19: the embedded app's current screen for this frame;
            // pins/lines recorded on another screen hide until return.
            const appScreenNow =
              bgKindOf(screen) === "url" ? (bridge[screen.id]?.appScreen ?? "") : "";
            const appStateNow =
              bgKindOf(screen) === "url" ? (bridge[screen.id]?.appState ?? null) : null;
            const pins = pinFeedback.filter((fb) => {
              if (fb.screenId !== screen.id) return false;
              const pinPl = fb.placements.find((pl) => pl.kind === "pin");
              const pinAppScreen = pinPl?.appScreen ?? "";
              if (pinAppScreen && appScreenNow && pinAppScreen !== appScreenNow) return false;
              // v23: a pin placed in a state shows only in that state.
              if (pinPl?.appState && appStateNow && !sameAppState(pinPl.appState, appStateNow)) {
                return false;
              }
              return true;
            });
            const screenDrag = dragVisual?.screenId === screen.id ? dragVisual : null;
            return (
              <div
                key={screen.id}
                ref={(el) => {
                  if (el) screenWrapRefs.current.set(screen.id, el);
                  else screenWrapRefs.current.delete(screen.id);
                  const g = gestureRef.current;
                  if (el && g?.kind === "dragScreen" && g.screenId === screen.id && g.activated) {
                    el.style.transform = `translate3d(${g.lastPos.x - g.startPos.x}px, ${g.lastPos.y - g.startPos.y}px, 0)`;
                  }
                }}
                className={`absolute ${dragActive ? "will-change-transform" : ""}`}
                style={{ left: screen.x, top: screen.y, width: f.w, height: f.h }}
              >
                <div
                  className={`absolute left-0 flex w-full items-center gap-2 px-1 text-[15px] font-semibold ${
                    isActive ? "text-white" : "text-[#94a3b8]"
                  }`}
                  style={{ top: -42, height: 38 }}
                >
                  <span className="min-w-0 max-w-[45%] truncate">{screen.name}</span>
                  <span className="min-w-0 truncate rounded bg-[#1e293b] px-1.5 py-0.5 text-[11px] font-normal text-[#94a3b8]">
                    {f.label} {f.w}×{f.h}
                    {bgKindOf(screen) === "screenshot"
                      ? " ・ スクショ"
                      : bgKindOf(screen) === "url"
                        ? " ・ URL埋め込み"
                        : ""}
                    {appScreenNow ? ` ・ 今: ${screenStateLabel(appScreenNow, appStateNow)}` : ""}
                  </span>
                  <button
                    type="button"
                    aria-label={`${screen.name}を${orientationOf(screen) === "landscape" ? "縦向き" : "横向き"}にする`}
                    className="shrink-0 rounded bg-[#1e293b] px-2 py-1 text-[12px] font-semibold text-[#93c5fd]"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => toggleOrientation(screen)}
                  >
                    ⇄ {orientationOf(screen) === "landscape" ? "縦向き" : "横向き"}
                  </button>
                </div>
                <div
                  className={`relative h-full w-full touch-none overflow-hidden bg-white shadow-[0_10px_36px_rgba(0,0,0,0.45)] ${
                    screen.kind === "web" ? "rounded-lg" : "rounded-[28px]"
                  } ${isActive ? "outline outline-[3px] outline-[#2563eb]" : "outline outline-1 outline-[#334155]"}`}
                >
                  {bgKindOf(screen) === "screenshot" && bgUrls[screen.id] && (
                    <img
                      src={bgUrls[screen.id]}
                      alt={`${screen.name}のスクリーンショット背景`}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      draggable={false}
                    />
                  )}
                  {bgKindOf(screen) === "url" &&
                    (screen.embedUrl ? (
                      <>
                        <iframe
                          key={`${screen.embedUrl}#${embedNonce[screen.id] ?? 0}`}
                          src={screen.embedUrl}
                          sandbox="allow-same-origin allow-scripts allow-forms allow-modals"
                          referrerPolicy="origin"
                          title={`${screen.name}の埋め込み画面`}
                          className="absolute inset-0 h-full w-full border-0 bg-white"
                          style={{
                            pointerEvents:
                              isActive && embedMode === "operate" && !pinMode && !dragActive
                                ? "auto"
                                : "none",
                          }}
                          onLoad={() => {
                            const id = screen.id;
                            const loadKey = `${id}|${screen.embedUrl}|${embedNonce[id] ?? 0}`;
                            embedLoadedRef.current.add(loadKey);
                            setEmbedLoadedKey((prev) =>
                              prev[id] === loadKey ? prev : { ...prev, [id]: loadKey },
                            );
                            setEmbedSlow((prev) => (prev[id] ? { ...prev, [id]: false } : prev));
                            // v19: a load is a new document in the
                            // embed (first load, reload, or operating
                            // to another page): discard the previous
                            // screen's list and ask the new one, in
                            // every mode. If the bridge script is not
                            // up yet, its ready announce asks again.
                            requestBridgeComponents(screen, { invalidate: true });
                            // v22: a queued 場所を見る navigate goes
                            // out after load (ready flushes it too).
                            flushNavigate(id);
                          }}
                          ref={(el) => {
                            if (!el) {
                              iframeRefs.current.delete(screen.id);
                              return;
                            }
                            iframeRefs.current.set(screen.id, el);
                            const id = screen.id;
                            const loadKey = `${id}|${screen.embedUrl}|${embedNonce[id] ?? 0}`;
                            window.setTimeout(() => {
                              // No load after a while: surface the fallback
                              // instead of leaving an empty frame.
                              if (!embedLoadedRef.current.has(loadKey)) {
                                setEmbedSlow((prev) => ({ ...prev, [id]: true }));
                              }
                            }, 8000);
                            window.setTimeout(() => {
                              // Loaded but still blank (app shell never
                              // rendered, so no bridge ready either): same
                              // guidance, dismissible if it IS showing.
                              if (!bridgeRef.current[id]?.readySeen) {
                                setEmbedSlow((prev) => ({ ...prev, [id]: true }));
                              }
                            }, 14000);
                          }}
                        />
                        {isActive && embedMode !== "operate" && (
                          <div aria-hidden className="absolute inset-0 touch-none" style={{ zIndex: 1 }} />
                        )}
                        {embedLoadedKey[screen.id] !==
                          `${screen.id}|${screen.embedUrl}|${embedNonce[screen.id] ?? 0}` &&
                          !embedSlow[screen.id] && (
                            <div
                              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/85 text-center"
                              style={{ zIndex: 20 }}
                              role="status"
                            >
                              <span className="block h-8 w-8 animate-spin rounded-full border-[3px] border-[#cbd5e1] border-t-[#2563eb]" />
                              <p className="text-[15px] font-semibold text-[#334155]">
                                読み込み中…
                              </p>
                              <p className="max-w-[85%] break-all text-[12px] text-[#64748b]">
                                {screen.embedUrl}
                              </p>
                            </div>
                          )}
                        {(() => {
                          const check = screen.embedUrl ? embedChecks[screen.embedUrl] : undefined;
                          const blocked = check?.verdict === "blocked";
                          const loadKey = `${screen.id}|${screen.embedUrl}|${embedNonce[screen.id] ?? 0}`;
                          const slow =
                            !blocked &&
                            embedSlow[screen.id] &&
                            embedSlowDismissed[screen.id] !== loadKey;
                          if (!blocked && !slow) return null;
                          return (
                            <div
                              className="absolute inset-x-3 top-3 rounded-xl bg-[#0f172a]/92 p-3.5 text-[#e2e8f0] shadow-lg"
                              style={{ zIndex: 30 }}
                            >
                              <p className="text-[15px] font-semibold leading-relaxed">
                                {blocked
                                  ? check.reason
                                  : "真っ白のままなら読み込めていない。開き直すか、URLを確認してほしい。"}
                              </p>
                              <p className="break-all pt-1 text-[13px] text-[#94a3b8]">{screen.embedUrl}</p>
                              <div className="flex flex-wrap gap-2 pt-2.5">
                                <button
                                  type="button"
                                  className="rounded-lg bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white"
                                  onClick={() => {
                                    setActiveScreenId(screen.id);
                                    fileRef.current?.click();
                                  }}
                                >
                                  スクショを取り込む
                                </button>
                                <button
                                  type="button"
                                  className="rounded-lg bg-[#1e293b] px-3 py-1.5 text-sm font-medium text-[#e2e8f0]"
                                  onClick={() => {
                                    setEmbedSlow((prev) => ({ ...prev, [screen.id]: false }));
                                    setEmbedNonce((prev) => ({
                                      ...prev,
                                      [screen.id]: (prev[screen.id] ?? 0) + 1,
                                    }));
                                  }}
                                >
                                  再読み込み
                                </button>
                                {!blocked && (
                                  <button
                                    type="button"
                                    className="rounded-lg bg-[#1e293b] px-3 py-1.5 text-sm font-medium text-[#e2e8f0]"
                                    onClick={() =>
                                      setEmbedSlowDismissed((prev) => ({
                                        ...prev,
                                        [screen.id]: loadKey,
                                      }))
                                    }
                                  >
                                    表示されている
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </>
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                        <p className="text-[16px] leading-relaxed text-[#64748b]">
                          URLがまだ入っていない。
                          <br />
                          下の欄にURLを入れて「反映」を押すと、実画面がここに映る。
                        </p>
                      </div>
                    ))}
                  {[...screen.components]
                    .sort((a, b) => a.z - b.z)
                    .map((comp) => (
                      <div
                        key={comp.id}
                        data-comp-id={comp.id}
                        className={`absolute cursor-grab ${
                          isActive && selectedCompIds.includes(comp.id)
                            ? "outline outline-[3px] outline-[#8b5cf6]"
                            : ""
                        }`}
                        style={{
                          left: comp.x,
                          top: comp.y,
                          width: comp.w,
                          height: comp.h,
                          zIndex: comp.z + 2,
                          // v10: the original fades to a trace while its
                          // ghost is being dragged.
                          opacity: screenDrag?.compIds.includes(comp.id) ? 0.3 : 1,
                          pointerEvents:
                            isActive &&
                            bgKindOf(screen) === "url" &&
                            embedMode !== "annotate"
                              ? "none"
                              : "auto",
                        }}
                      >
                        <ComponentFace comp={comp} />
                        {comp.targetScreenId && (
                          <span className="absolute -right-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[#2563eb] text-[13px] font-bold text-white">
                            →
                          </span>
                        )}
                        {isActive && comp.id === selectedCompId && selectionCount === 1 && (
                          <SelectionHandles
                            rect={{ x: 0, y: 0, w: comp.w, h: comp.h }}
                            hs={Math.min(56, Math.max(14, 18 / view.scale))}
                          />
                        )}
                        {comp.locked && (
                          <span className="absolute -left-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[#8b5cf6] text-[12px] text-white" aria-hidden>
                            🔒
                          </span>
                        )}
                      </div>
                    ))}
                  <StrokeLayer
                    screen={screen}
                    appScreen={appScreenNow}
                    appState={appStateNow}
                    draft={draft && gestureRef.current?.kind === "draw" && gestureRef.current.screenId === screen.id ? draft : null}
                    draftLineRef={(el) => {
                      draftLineElRef.current = el;
                      if (el && draftPointsStrRef.current) {
                        el.setAttribute("points", draftPointsStrRef.current);
                      }
                    }}
                    fadedIds={
                      screenDrag && screenDrag.strokes.length > 0
                        ? new Set(screenDrag.strokes.map((st) => st.id))
                        : undefined
                    }
                  />
                  <MoveArrowLayer screen={screen} />
                  {/* v8: selected strokes as objects, lasso loop.
                      v10: the loop is updated by direct DOM writes.
                      v19: a selected stroke hidden on another app
                      screen shows no box either. */}
                  {isActive &&
                    screen.strokes
                      .filter(
                        (st) =>
                          selectedStrokeIds.includes(st.id) &&
                          strokeOnAppScreen(st, appScreenNow, appStateNow),
                      )
                      .map((st) => {
                        const r = strokeRect(st);
                        return (
                          <div
                            key={st.id}
                            aria-hidden
                            className="pointer-events-none absolute rounded-md border-2 border-dashed border-[#8b5cf6]"
                            style={{
                              left: r.x - 4,
                              top: r.y - 4,
                              width: r.w + 8,
                              height: r.h + 8,
                              zIndex: 65,
                              opacity: screenDrag?.strokes.some((s2) => s2.id === st.id)
                                ? 0.3
                                : 1,
                            }}
                          />
                        );
                      })}
                  {isActive && lassoPoints && (
                    <svg
                      aria-hidden
                      className="pointer-events-none absolute inset-0"
                      style={{ zIndex: 66 }}
                      width={f.w}
                      height={f.h}
                      viewBox={`0 0 ${f.w} ${f.h}`}
                    >
                      <polygon
                        ref={(el) => {
                          lassoPolyRef.current = el;
                          const g = gestureRef.current;
                          if (el && g?.kind === "lasso" && g.screenId === screen.id) {
                            el.setAttribute(
                              "points",
                              g.points.map((pt) => `${pt.x},${pt.y}`).join(" "),
                            );
                          }
                        }}
                        points={lassoPoints.map((pt) => `${pt.x},${pt.y}`).join(" ")}
                        fill="#8b5cf6"
                        fillOpacity="0.12"
                        stroke="#8b5cf6"
                        strokeWidth={2.5 / view.scale}
                        strokeDasharray={`${7 / view.scale} ${5 / view.scale}`}
                      />
                    </svg>
                  )}
                  {/* v6 move-instruction overlay: bridge component frames,
                      the picked control, hand-drawn boxes, destination
                      and the move arrow. */}
                  {moveDraft?.screenId === screen.id &&
                    (() => {
                      const info = bridge[screen.id] ?? emptyBridge;
                      const showFrames =
                        moveDraft.source === "bridge" &&
                        !info.stale &&
                        (moveDraft.stage === "pick" || moveDraft.stage === "dest");
                      const o = moveDraft.origin;
                      const d = moveDraft.dest;
                      return (
                        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ zIndex: 70 }}>
                          {showFrames && (
                            <>
                              {/* v24: frames only for picked members —
                                  rendering a frame div per bridge
                                  component (often hundreds) made every
                                  editor render diff them all. The
                                  touched/hovered control's frame is the
                                  single direct-DOM element below. */}
                              {(() => {
                                const memberIds = new Set(
                                  moveMembers(moveDraft)
                                    .map((m) => m.comp?.id)
                                    .filter(Boolean),
                                );
                                if (memberIds.size === 0) return null;
                                return bridgeMappedRects(screen, info)
                                  .filter(({ c }) => memberIds.has(c.id))
                                  .map(({ c, r }) => (
                                    <div
                                      key={c.id}
                                      className="absolute rounded-md border-2 border-[#e11d48]/80"
                                      style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                                    />
                                  ));
                              })()}
                              <div
                                ref={(el) => {
                                  hoverFrameElRef.current = el;
                                  if (el) applyHoverFrame();
                                }}
                                className="absolute rounded-md border-2"
                                style={{ display: "none" }}
                              >
                                <span
                                  ref={(el) => {
                                    hoverLabelElRef.current = el;
                                    if (el) applyHoverFrame();
                                  }}
                                  className="absolute -top-6 left-0 max-w-[220px] truncate rounded px-1.5 py-0.5 text-[13px] font-bold text-white"
                                />
                              </div>
                            </>
                          )}
                          {(() => {
                            const hs = Math.min(56, Math.max(14, 18 / view.scale));
                            const originBox = o ? (
                              <div
                                key="origin"
                                className="absolute cursor-grab rounded-md border-[3px] border-[#8b5cf6] bg-[#e11d48]/10"
                                style={{
                                  left: o.x,
                                  top: o.y,
                                  width: o.w,
                                  height: o.h,
                                  opacity: screenDrag?.boxWhich === "origin" ? 0.35 : 1,
                                }}
                              >
                                <span className="absolute -top-6 left-0 max-w-[220px] truncate rounded bg-[#e11d48] px-1.5 py-0.5 text-[13px] font-bold text-white">
                                  ✕{" "}
                                  {moveMembers(moveDraft).length > 1
                                    ? `${moveMembers(moveDraft).length}つの部品`
                                    : moveDraft.comp?.name || moveDraft.label.trim() || "今ここ"}
                                  {moveDraft.lockedOrigin ? " 🔒" : ""}
                                </span>
                              </div>
                            ) : null;
                            const sdPreview =
                              moveMembers(moveDraft).length === 1
                                ? moveDraft.styleDraft
                                : undefined;
                            const previewFace = () =>
                              sdPreview ? (
                                <span
                                  className="flex h-full w-full items-center justify-center overflow-hidden rounded-md px-1 text-center font-semibold"
                                  style={{
                                    fontSize: sdPreview.fontSize
                                      ? `${sdPreview.fontSize}px`
                                      : undefined,
                                    padding: sdPreview.padding
                                      ? `${sdPreview.padding}px`
                                      : undefined,
                                    color: sdPreview.color || "#ffffff",
                                    backgroundColor:
                                      sdPreview.backgroundColor || "transparent",
                                  }}
                                >
                                  {moveDraft.comp?.name || moveDraft.label.trim() || "部品"}
                                </span>
                              ) : null;
                            const destBox = d ? (
                              <div
                                key="dest"
                                className="absolute cursor-grab rounded-md border-[3px] border-[#8b5cf6] bg-[#16a34a]/15"
                                style={{
                                  left: d.x,
                                  top: d.y,
                                  width: d.w,
                                  height: d.h,
                                  opacity: screenDrag?.boxWhich === "dest" ? 0.35 : 1,
                                }}
                              >
                                {previewFace()}
                                <span className="absolute -top-6 left-0 truncate rounded bg-[#16a34a] px-1.5 py-0.5 text-[13px] font-bold text-white">
                                  移動先
                                  {positionLabel(d, f) ? `（${positionLabel(d, f)}）` : ""}
                                  {moveDraft.lockedDest ? " 🔒" : ""}
                                </span>
                              </div>
                            ) : null;
                            // v14 style preview before a destination is
                            // chosen: desired size/look at the origin.
                            const stylePreviewBox =
                              !d && o && sdPreview ? (
                                <div
                                  key="style-preview"
                                  className="absolute rounded-md border-[3px] border-dashed border-[#16a34a] bg-[#16a34a]/10"
                                  style={{
                                    left: o.x,
                                    top: o.y,
                                    width: sdPreview.w,
                                    height: sdPreview.h,
                                  }}
                                >
                                  {previewFace()}
                                </div>
                              ) : null;
                            const ordered =
                              moveDraft.topBox === "origin"
                                ? [destBox, stylePreviewBox, originBox]
                                : [originBox, stylePreviewBox, destBox];
                            const handleBox = activeBox ?? (d ? "dest" : "origin");
                            return (
                              <>
                                {ordered}
                                {handleBox === "origin" && o && (
                                  <SelectionHandles rect={o} hs={hs} />
                                )}
                                {handleBox === "dest" && d && (
                                  <SelectionHandles rect={d} hs={hs} />
                                )}
                              </>
                            );
                          })()}
                          {boxDraftRect && (
                            <div
                              ref={(el) => {
                                boxDraftElRef.current = el;
                                const g = gestureRef.current;
                                if (el && g?.kind === "box" && g.screenId === screen.id) {
                                  el.style.left = `${g.currentRect.x}px`;
                                  el.style.top = `${g.currentRect.y}px`;
                                  el.style.width = `${g.currentRect.w}px`;
                                  el.style.height = `${g.currentRect.h}px`;
                                }
                              }}
                              className="absolute rounded-md border-[3px] border-dashed border-[#8b5cf6] bg-[#8b5cf6]/10"
                              style={{
                                left: boxDraftRect.x,
                                top: boxDraftRect.y,
                                width: boxDraftRect.w,
                                height: boxDraftRect.h,
                              }}
                            />
                          )}
                          {o && d && (
                            <svg
                              className="absolute inset-0"
                              width={f.w}
                              height={f.h}
                              viewBox={`0 0 ${f.w} ${f.h}`}
                            >
                              <defs>
                                <marker
                                  id={`move-draft-arrow-${screen.id}`}
                                  viewBox="0 0 10 10"
                                  refX="8"
                                  refY="5"
                                  markerWidth="7"
                                  markerHeight="7"
                                  orient="auto-start-reverse"
                                >
                                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#e11d48" />
                                </marker>
                              </defs>
                              <line
                                x1={o.x + o.w / 2}
                                y1={o.y + o.h / 2}
                                x2={d.x + d.w / 2}
                                y2={d.y + d.h / 2}
                                stroke="#e11d48"
                                strokeWidth="4"
                                strokeDasharray="10 7"
                                strokeLinecap="round"
                                markerEnd={`url(#move-draft-arrow-${screen.id})`}
                              />
                            </svg>
                          )}
                        </div>
                      );
                    })()}
                  {/* v10 drag layer: faint origin trace +
                      arrow, and the ghost that follows the finger/pen.
                      Mounted once per drag; motion is transform writes. */}
                  {screenDrag && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0"
                      style={{ zIndex: 90 }}
                    >
                      {screenDrag.trace &&
                        screenDrag.items.map((item) => (
                          <div
                            key={`trace-${item.key}`}
                            className="absolute rounded-md border-[3px] border-dashed border-[#e11d48]/70 bg-[#e11d48]/5"
                            style={{
                              left: item.rect.x,
                              top: item.rect.y,
                              width: item.rect.w,
                              height: item.rect.h,
                            }}
                          >
                            {!screenDrag.boxWhich && (
                              <span className="absolute -top-6 left-0 max-w-[220px] truncate rounded bg-[#e11d48]/85 px-1.5 py-0.5 text-[13px] font-bold text-white">
                                ✕ {item.label}
                              </span>
                            )}
                          </div>
                        ))}
                      {screenDrag.trace && (
                        <svg
                          className="absolute inset-0"
                          width={f.w}
                          height={f.h}
                          viewBox={`0 0 ${f.w} ${f.h}`}
                        >
                          <defs>
                            <marker
                              id={`drag-arrow-${screen.id}`}
                              viewBox="0 0 10 10"
                              refX="8"
                              refY="5"
                              markerWidth="7"
                              markerHeight="7"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 0 L 10 5 L 0 10 z" fill="#e11d48" />
                            </marker>
                          </defs>
                          <line
                            ref={(el) => {
                              dragArrowRef.current = el;
                              const g = gestureRef.current;
                              if (el && g?.kind === "dragMove") {
                                el.setAttribute(
                                  "x2",
                                  String(
                                    screenDrag.bbox.x +
                                      screenDrag.bbox.w / 2 +
                                      g.lastDelta.x,
                                  ),
                                );
                                el.setAttribute(
                                  "y2",
                                  String(
                                    screenDrag.bbox.y +
                                      screenDrag.bbox.h / 2 +
                                      g.lastDelta.y,
                                  ),
                                );
                              }
                            }}
                            x1={screenDrag.bbox.x + screenDrag.bbox.w / 2}
                            y1={screenDrag.bbox.y + screenDrag.bbox.h / 2}
                            x2={screenDrag.bbox.x + screenDrag.bbox.w / 2}
                            y2={screenDrag.bbox.y + screenDrag.bbox.h / 2}
                            stroke="#e11d48"
                            strokeWidth="4"
                            strokeDasharray="10 7"
                            strokeLinecap="round"
                            markerEnd={`url(#drag-arrow-${screen.id})`}
                          />
                        </svg>
                      )}
                      <div
                        ref={(el) => {
                          dragGhostRef.current = el;
                          const g = gestureRef.current;
                          if (!el || !g) return;
                          if (
                            g.kind === "dragMove" ||
                            g.kind === "dragSelection" ||
                            g.kind === "dragComp"
                          ) {
                            el.style.transform = `translate3d(${g.lastDelta.x}px, ${g.lastDelta.y}px, 0)`;
                          } else if (g.kind === "adjustBox") {
                            if (g.handle === "move") {
                              el.style.transform = `translate3d(${g.lastRect.x - g.startRect.x}px, ${g.lastRect.y - g.startRect.y}px, 0)`;
                            } else {
                              el.style.left = `${g.lastRect.x}px`;
                              el.style.top = `${g.lastRect.y}px`;
                              el.style.width = `${g.lastRect.w}px`;
                              el.style.height = `${g.lastRect.h}px`;
                            }
                          }
                        }}
                        className="absolute will-change-transform"
                        style={{
                          left: screenDrag.bbox.x,
                          top: screenDrag.bbox.y,
                          width: screenDrag.bbox.w,
                          height: screenDrag.bbox.h,
                          opacity: 0.97,
                        }}
                      >
                        {screenDrag.items.length + screenDrag.strokes.length > 1 && (
                          <div className="absolute -inset-1 rounded-lg border-2 border-dashed border-[#8b5cf6]" />
                        )}
                        {screenDrag.strokes.length > 0 && (
                          <svg
                            className="absolute inset-0 overflow-visible"
                            width={screenDrag.bbox.w}
                            height={screenDrag.bbox.h}
                            viewBox={`0 0 ${screenDrag.bbox.w} ${screenDrag.bbox.h}`}
                          >
                            {screenDrag.strokes.map((st) => (
                              <polyline
                                key={st.id}
                                points={st.points
                                  .map(
                                    (pt) =>
                                      `${pt.x - screenDrag.bbox.x},${pt.y - screenDrag.bbox.y}`,
                                  )
                                  .join(" ")}
                                fill="none"
                                stroke={st.color}
                                strokeWidth={
                                  st.tool === "highlighter" ? st.width * 3.2 : st.width
                                }
                                strokeOpacity={st.tool === "highlighter" ? 0.32 : 1}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            ))}
                          </svg>
                        )}
                        {screenDrag.items.map((item) => (
                          <div
                            key={item.key}
                            className={`absolute ${
                              item.tone === "bridge"
                                ? "rounded-md border-[3px] border-[#16a34a] bg-[#16a34a]/20"
                                : item.tone === "origin"
                                  ? "rounded-md border-[3px] border-[#8b5cf6] bg-[#e11d48]/15"
                                  : item.tone === "dest"
                                    ? "rounded-md border-[3px] border-[#8b5cf6] bg-[#16a34a]/20"
                                    : "outline outline-[3px] outline-[#8b5cf6]"
                            }`}
                            style={{
                              left: item.rect.x - screenDrag.bbox.x,
                              top: item.rect.y - screenDrag.bbox.y,
                              width: item.rect.w,
                              height: item.rect.h,
                            }}
                          >
                            {item.comp && <ComponentFace comp={item.comp} />}
                            {item.tone !== "placed" && (
                              <span
                                className={`absolute -top-6 left-0 max-w-[240px] truncate rounded px-1.5 py-0.5 text-[13px] font-bold text-white ${
                                  item.tone === "origin" ? "bg-[#e11d48]" : "bg-[#16a34a]"
                                }`}
                              >
                                {item.tone === "origin"
                                  ? `✕ ${item.label}`
                                  : item.tone === "dest"
                                    ? "移動先"
                                    : item.label}
                              </span>
                            )}
                          </div>
                        ))}
                        {!screenDrag.resize &&
                          screenDrag.items.length === 1 &&
                          screenDrag.strokes.length === 0 && (
                            <SelectionHandles
                              rect={{
                                x: 0,
                                y: 0,
                                w: screenDrag.bbox.w,
                                h: screenDrag.bbox.h,
                              }}
                              hs={Math.min(56, Math.max(14, 18 / view.scale))}
                            />
                          )}
                      </div>
                    </div>
                  )}
                  {/* v14 指示束 markers: numbered, in bundle order */}
                  {bundle?.screenId === screen.id &&
                    bundle.items.map((item, i) => (
                      <span
                        key={item.id}
                        title={item.label}
                        className="pointer-events-none absolute z-30 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#7c3aed] text-[14px] font-bold text-white shadow"
                        style={{ left: item.x, top: item.y }}
                      >
                        {i + 1}
                      </span>
                    ))}
                  {/* v14 実装後照合 overlay: 指示先 (green dashed) vs
                      今の位置 (blue = 合っている / red = ずれている) */}
                  {verifyFeedbackId !== null &&
                    (() => {
                      const fb = feedbackList.find((x) => x.id === verifyFeedbackId);
                      if (!fb || fb.screenId !== screen.id) return null;
                      const info = bridge[screen.id] ?? emptyBridge;
                      if (info.status !== "ready" || info.stale) return null;
                      const targets = fb.placements.filter(
                        (pl) => pl.kind === "move" || pl.kind === "style",
                      );
                      const scaleX =
                        targets[0] && targets[0].frameW > 0
                          ? f.w / targets[0].frameW
                          : 1;
                      const scaleY =
                        targets[0] && targets[0].frameH > 0
                          ? f.h / targets[0].frameH
                          : 1;
                      return (
                        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ zIndex: 80 }}>
                          {targets.map((pl, i) => {
                            const dest: Rect = {
                              x: (pl.toX ?? pl.x) * scaleX,
                              y: (pl.toY ?? pl.y) * scaleY,
                              w: (pl.toW ?? pl.w) * scaleX,
                              h: (pl.toH ?? pl.h) * scaleY,
                            };
                            const v = verifyPlacement(pl, screen, info);
                            return (
                              <div key={`${pl.componentId}-${i}`}>
                                <div
                                  className="absolute rounded-md border-[3px] border-dashed border-[#16a34a] bg-[#16a34a]/10"
                                  style={{ left: dest.x, top: dest.y, width: dest.w, height: dest.h }}
                                >
                                  <span className="absolute -top-6 left-0 truncate rounded bg-[#16a34a] px-1.5 py-0.5 text-[13px] font-bold text-white">
                                    指示先「{pl.componentName}」
                                  </span>
                                </div>
                                {v.current && (
                                  <div
                                    className={`absolute rounded-md ${
                                      v.state === "match"
                                        ? "border-2 border-[#16a34a]/60 bg-[#16a34a]/5"
                                        : "border-[3px] border-[#e11d48] bg-[#e11d48]/10"
                                    }`}
                                    style={{
                                      left: v.current.x,
                                      top: v.current.y,
                                      width: v.current.w,
                                      height: v.current.h,
                                    }}
                                  >
                                    <span
                                      className={`absolute -bottom-6 left-0 truncate rounded px-1.5 py-0.5 text-[13px] font-bold text-white ${
                                        v.state === "match" ? "bg-[#16a34a]/80" : "bg-[#e11d48]"
                                      }`}
                                    >
                                      {v.state === "match"
                                        ? "合っている"
                                        : `ズレ 横${v.dx}・縦${v.dy}${v.dw ? `・幅${v.dw > 0 ? "+" : ""}${v.dw}` : ""}${v.dh ? `・高さ${v.dh > 0 ? "+" : ""}${v.dh}` : ""}px`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  {/* v22 場所を見る marks: pin point, a move's origin /
                      destination frames. Shown only after the embed
                      answered ok (or marks-only for rows with no saved
                      screen name) — never while waiting / after failure,
                      so they cannot sit on the wrong screen. */}
                  {placeView &&
                    placeView.screenId === screen.id &&
                    (placeView.status === "shown" || placeView.status === "marks") &&
                    (() => {
                      const fb = feedbackList.find((x) => x.id === placeView.feedbackId);
                      if (!fb) return null;
                      return (
                        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ zIndex: 85 }}>
                          {placeMarksOf(fb, screen).map((mark) =>
                            mark.kind === "pin" ? (
                              <span
                                key={mark.key}
                                className="absolute flex -translate-x-1/2 -translate-y-full flex-col items-center"
                                style={{ left: mark.rect.x, top: mark.rect.y }}
                              >
                                <span className="whitespace-nowrap rounded bg-[#e11d48] px-1.5 py-0.5 text-[13px] font-bold text-white">
                                  {mark.label}
                                </span>
                                <span className="mt-0.5 block h-4 w-4 rounded-full border-[3px] border-white bg-[#e11d48] shadow" />
                              </span>
                            ) : (
                              <div
                                key={mark.key}
                                className={`absolute rounded-md ${
                                  mark.kind === "dest"
                                    ? "border-[3px] border-[#16a34a] bg-[#16a34a]/10"
                                    : mark.kind === "origin"
                                      ? "border-[3px] border-dashed border-[#d97706] bg-[#d97706]/10"
                                      : "border-[3px] border-[#e11d48] bg-[#e11d48]/10"
                                }`}
                                style={{
                                  left: mark.rect.x,
                                  top: mark.rect.y,
                                  width: mark.rect.w,
                                  height: mark.rect.h,
                                }}
                              >
                                <span
                                  className={`absolute -top-6 left-0 truncate rounded px-1.5 py-0.5 text-[13px] font-bold text-white ${
                                    mark.kind === "dest"
                                      ? "bg-[#16a34a]"
                                      : mark.kind === "origin"
                                        ? "bg-[#d97706]"
                                        : "bg-[#e11d48]"
                                  }`}
                                  style={{ maxWidth: Math.max(72, f.w - mark.rect.x - 4) }}
                                >
                                  {mark.label}
                                </span>
                              </div>
                            ),
                          )}
                        </div>
                      );
                    })()}
                  {pins.map((fb, i) => {
                    const pos = pinPosIn(screen, fb);
                    return (
                      <span
                        key={fb.id}
                        title={fb.body}
                        className="pointer-events-none absolute z-20 flex h-8 w-8 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-[#e11d48] text-[14px] font-bold text-white shadow"
                        style={{ left: pos.x, top: pos.y }}
                      >
                        {i + 1}
                      </span>
                    );
                  })}
                  {pendingPin?.screenId === screen.id && (
                    <span
                      className="pointer-events-none absolute z-20 flex h-8 w-8 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-[#d97706] text-[14px] font-bold text-white shadow"
                      style={{ left: pendingPin.x, top: pendingPin.y }}
                    >
                      !
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* v18: while a drag is active a transparent cover sits over the
            frames/embeds so an iframe cannot steal the pointer mid-drag
            (events still bubble to the canvas handlers; pills stay
            above it). Removed on release. */}
        {dragActive && (
          <div aria-hidden data-drag-cover className="absolute inset-0 z-[15] touch-none" />
        )}

        {doc.screens.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="pointer-events-auto max-w-md rounded-2xl bg-[#16213a] p-6 text-center">
              <p className="text-lg font-bold">画面がまだない</p>
              <p className="pt-2 text-sm leading-relaxed text-[#94a3b8]">
                既存アプリへの赤入れなら、URLを埋め込んで実画面の上に描くか、スクリーンショットを取り込む（貼り付け⌘Vも可）。新規スケッチなら画面枠を追加して、Apple
                Pencilで直接描く。
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-4">
                <button type="button" onClick={addEmbedScreen} className={btnPrimary}>
                  URLを埋め込む
                </button>
                {EMBED_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => addEmbedPreset(preset)}
                    className={btn}
                  >
                    {preset.name}を埋め込む
                  </button>
                ))}
                <button type="button" onClick={() => fileRef.current?.click()} className={btn}>
                  スクショを取り込む
                </button>
                <button type="button" onClick={() => addScreen("iphone", "portrait")} className={btn}>
                  iPhone縦枠
                </button>
                <button type="button" onClick={() => addScreen("iphone", "landscape")} className={btn}>
                  iPhone横枠
                </button>
                <button type="button" onClick={() => addScreen("ipad", "portrait")} className={btn}>
                  iPad縦枠
                </button>
                <button type="button" onClick={() => addScreen("ipad", "landscape")} className={btn}>
                  iPad横枠
                </button>
                <button type="button" onClick={() => addScreen("web", "portrait")} className={btn}>
                  Web縦枠
                </button>
                <button type="button" onClick={() => addScreen("web", "landscape")} className={btn}>
                  Web横枠
                </button>
              </div>
            </div>
          </div>
        )}

        {pinMode && (
          <p className="absolute left-1/2 top-14 z-20 max-w-[calc(100vw-16px)] -translate-x-1/2 truncate rounded-full bg-[#d97706] px-4 py-1.5 text-sm font-semibold text-white shadow">
            タップしてピンを置く
            {activeScreen && freshAppScreen(bridge[activeScreen.id])
              ? `（今: ${freshScreenStateLabel(bridge[activeScreen.id])}）`
              : ""}
            <button type="button" onClick={() => setPinMode(false)} className="ml-3 underline">
              やめる
            </button>
          </p>
        )}
        {notice && !feedbackOpen && !moveDraft && tool !== "lasso" && embedMode !== "select" && (
          <p
            role="status"
            className="absolute bottom-28 left-1/2 w-[min(92vw,560px)] -translate-x-1/2 rounded-xl bg-[#1e293b] px-4 py-2.5 text-center text-sm shadow-lg"
          >
            {notice}
            <button type="button" onClick={() => setNotice("")} aria-label="通知を閉じる" className="ml-3 text-[#94a3b8]">
              ✕
            </button>
          </p>
        )}
        {/* floating selection panel (screen / component settings) */}
        {panelOpen && !dragVisual && (selectedComp || activeScreen) && (
          <div
            className="absolute right-2 top-2 z-20 max-h-[calc(100%-7rem)] w-[min(360px,92vw)] overflow-y-auto rounded-2xl border border-[#334155] bg-[#16213a]/95 p-3 shadow-2xl backdrop-blur"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 pb-2">
              <p className="flex-1 text-sm font-bold">{selectedComp ? "部品設定" : "画面設定"}</p>
              <button type="button" className={btn} aria-label="設定パネルを閉じる" onClick={() => setPanelOpen(false)}>
                ✕ 閉じる
              </button>
            </div>
      {selectedComp && activeScreen ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{compLabel(selectedComp)}</span>
          <input
            aria-label="部品の文字"
            {...FIELDS.saveSavedPart.text}
            value={selectedComp.text}
            onFocus={pushHistory}
            onChange={(e) => patchComp({ text: e.target.value })}
            className={`${inputCls} min-w-0 flex-1 basis-44`}
          />
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="部品の色">
            <span className="text-xs text-[#64748b]">色</span>
            {COMP_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={`部品の色 ${c.name}`}
                aria-pressed={(selectedComp.color ?? "") === c.value}
                onClick={() => patchComp({ color: c.value }, true)}
                className={`h-7 w-7 rounded-full border-2 ${(selectedComp.color ?? "") === c.value ? "border-white" : "border-[#334155]"}`}
                style={{ backgroundColor: c.value }}
              />
            ))}
            <input
              type="color"
              aria-label="部品の色を自由に選ぶ"
              value={selectedComp.color || "#2563eb"}
              onChange={(e) => patchComp({ color: e.target.value })}
              className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-[#334155] bg-[#0f172a] p-0.5"
            />
          </div>
          <label className="flex items-center gap-1.5 text-sm text-[#94a3b8]">
            幅
            <input
              type="number"
              aria-label="部品の幅"
              value={selectedComp.w}
              min={24}
              max={frameOf(activeScreen).w}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) patchComp({ w: Math.max(24, Math.min(frameOf(activeScreen).w, Math.round(v))) });
              }}
              className="w-20 rounded-lg border border-[#334155] bg-[#0f172a] px-2 py-2 text-base text-[#e2e8f0]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-[#94a3b8]">
            高さ
            <input
              type="number"
              aria-label="部品の高さ"
              value={selectedComp.h}
              min={24}
              max={frameOf(activeScreen).h}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) patchComp({ h: Math.max(24, Math.min(frameOf(activeScreen).h, Math.round(v))) });
              }}
              className="w-20 rounded-lg border border-[#334155] bg-[#0f172a] px-2 py-2 text-base text-[#e2e8f0]"
            />
          </label>
          <span className="text-xs text-[#64748b]">
            位置 左上 {Math.round((selectedComp.x / frameOf(activeScreen).w) * 100)}% /{" "}
            {Math.round((selectedComp.y / frameOf(activeScreen).h) * 100)}%（画面内）
          </span>
          {selectedComp.type !== "origin" ? (
            <button type="button" className={btn} onClick={addMoveOrigin}>
              移動元の印を付ける
            </button>
          ) : (
            <label className="flex items-center gap-1.5 text-sm text-[#94a3b8]">
              移動先
              <select
                aria-label="移動先の部品"
                value={selectedComp.linkedCompId ?? ""}
                onChange={(e) => patchComp({ linkedCompId: e.target.value || null }, true)}
                className="rounded-lg border border-[#334155] bg-[#0f172a] px-2 py-2 text-base text-[#e2e8f0]"
              >
                <option value="">未指定</option>
                {activeScreen.components
                  .filter((c) => c.id !== selectedComp.id && c.type !== "origin")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {compLabel(c)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="flex items-center gap-1.5 text-sm text-[#94a3b8]">
            押したら
            <select
              aria-label="遷移先の画面"
              value={selectedComp.targetScreenId ?? ""}
              onChange={(e) => patchComp({ targetScreenId: e.target.value || null }, true)}
              className="rounded-lg border border-[#334155] bg-[#0f172a] px-2 py-2 text-base text-[#e2e8f0]"
            >
              <option value="">遷移なし</option>
              {doc.screens
                .filter((s) => s.id !== activeScreen.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}へ
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className={btn}
            onClick={() => {
              const copy: Comp = {
                ...selectedComp,
                id: uid(),
                x: selectedComp.x + 18,
                y: selectedComp.y + 18,
                z: Math.max(0, ...activeScreen.components.map((c) => c.z)) + 1,
              };
              updateScreen(activeScreen.id, (s) => ({ ...s, components: [...s.components, copy] }), true);
              setSelectedCompId(copy.id);
            }}
          >
            複製
          </button>
          <button
            type="button"
            className={btn}
            onClick={() =>
              patchComp({ z: Math.max(0, ...activeScreen.components.map((c) => c.z)) + 1 }, true)
            }
          >
            前面
          </button>
          <button
            type="button"
            className={btn}
            onClick={() =>
              patchComp({ z: Math.min(0, ...activeScreen.components.map((c) => c.z)) - 1 }, true)
            }
          >
            背面
          </button>
          <button
            type="button"
            className={`${btn} text-[#fda4af]`}
            onClick={() => {
              updateScreen(
                activeScreen.id,
                (s) => ({
                  ...s,
                  components: s.components
                    .filter((c) => c.id !== selectedComp.id)
                    .map((c) =>
                      c.linkedCompId === selectedComp.id ? { ...c, linkedCompId: null } : c,
                    ),
                }),
                true,
              );
              setSelectedCompId(null);
            }}
          >
            削除
          </button>
          <button type="button" className={btn} onClick={() => setSelectedCompId(null)}>
            選択解除
          </button>
        </div>
      ) : activeScreen ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-sm text-[#94a3b8]">
            画面名
            <input
              aria-label="画面名"
              value={activeScreen.name}
              onFocus={pushHistory}
              onChange={(e) => updateScreen(activeScreen.id, (s) => ({ ...s, name: e.target.value }))}
              {...FIELDS.createFeedback.screenName}
              className={`${inputCls} min-w-0 flex-1`}
            />
          </label>
          <span className="text-xs text-[#64748b]">
            {frameOf(activeScreen).label} {frameOf(activeScreen).w}×{frameOf(activeScreen).h} ・ 部品{" "}
            {activeScreen.components.length} ・ 線 {activeScreen.strokes.length}
            {(() => {
              const now = bridge[activeScreen.id]?.appScreen ?? "";
              const nowState = bridge[activeScreen.id]?.appState ?? null;
              const hidden = now
                ? activeScreen.strokes.filter((st) => !strokeOnAppScreen(st, now, nowState)).length
                : 0;
              return hidden > 0 ? `（別の画面・状態の線${hidden}本は今隠れている）` : "";
            })()}
          </span>
          <button
            type="button"
            className={btn}
            aria-label={`${activeScreen.name}を${orientationOf(activeScreen) === "landscape" ? "縦向き" : "横向き"}にする`}
            onClick={() => toggleOrientation(activeScreen)}
          >
            ⇄ {orientationOf(activeScreen) === "landscape" ? "縦向きにする" : "横向きにする"}
          </button>
          <div className="flex items-center gap-1.5" role="group" aria-label="画面の背景">
            <span className="text-xs text-[#64748b]">背景</span>
            {(
              [
                { kind: "none" as BgKind, label: "なし" },
                { kind: "screenshot" as BgKind, label: "スクショ" },
                { kind: "url" as BgKind, label: "URL埋め込み" },
              ]
            ).map((b) => (
              <button
                key={b.kind}
                type="button"
                aria-pressed={bgKindOf(activeScreen) === b.kind}
                onClick={() => setScreenBgKind(activeScreen, b.kind)}
                className={bgKindOf(activeScreen) === b.kind ? btnPrimary : btn}
              >
                {b.label}
              </button>
            ))}
          </div>
          {bgKindOf(activeScreen) === "screenshot" && activeScreen.bgKey && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                const key = activeScreen.bgKey;
                updateScreen(
                  activeScreen.id,
                  (s) => ({ ...s, bgKey: null, bgKind: "none" }),
                  true,
                );
                if (key) void api.deleteScreenshot({ key }).catch(() => undefined);
              }}
            >
              スクショを外す
            </button>
          )}
          {bgKindOf(activeScreen) === "screenshot" && (
            <button type="button" className={btn} onClick={() => startBoxed(activeScreen)}>
              四角で囲んで移動指示
            </button>
          )}
          {bgKindOf(activeScreen) === "url" && (
            <>
              <label className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm text-[#94a3b8]">
                埋め込むURL
                <input
                  aria-label="埋め込むURL"
                  value={embedDraft}
                  onChange={(e) => setEmbedDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyEmbedUrl(activeScreen, embedDraft);
                  }}
                  inputMode="url"
                  placeholder="https://…"
                  className={`${inputCls} min-w-0 flex-1`}
                />
              </label>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => applyEmbedUrl(activeScreen, embedDraft)}
              >
                反映
              </button>
              <button
                type="button"
                className={btn}
                disabled={!appUrl}
                onClick={() => applyEmbedUrl(activeScreen, appUrl)}
              >
                対象アプリURLを入れる
              </button>
              {EMBED_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  className={btn}
                  onClick={() => addEmbedPreset(preset)}
                >
                  {preset.name}を追加
                </button>
              ))}
              <div className="flex items-center gap-1.5" role="group" aria-label="埋め込み画面の操作モード">
                <button
                  type="button"
                  aria-pressed={embedMode === "operate"}
                  onClick={() => setEmbedMode("operate")}
                  className={embedMode === "operate" ? btnPrimary : btn}
                >
                  操作モード
                </button>
                <button
                  type="button"
                  aria-pressed={embedMode === "select"}
                  onClick={() => {
                    setPanelOpen(false);
                    setEmbedMode("select");
                  }}
                  className={embedMode === "select" ? btnPrimary : btn}
                >
                  部品選択モード
                </button>
              </div>
              <button type="button" className={btn} onClick={() => startBoxed(activeScreen)}>
                四角で囲んで移動指示
              </button>
              <button
                type="button"
                className={btn}
                disabled={!activeScreen.embedUrl}
                onClick={() => {
                  setEmbedSlow((prev) => ({ ...prev, [activeScreen.id]: false }));
                  setEmbedNonce((prev) => ({
                    ...prev,
                    [activeScreen.id]: (prev[activeScreen.id] ?? 0) + 1,
                  }));
                }}
              >
                再読み込み
              </button>
              <span className="basis-full text-xs leading-relaxed text-[#64748b]">
                {embedMode === "operate"
                  ? "操作モード: 埋め込んだ画面をそのまま触れる。移動は枠の外をドラッグ。赤入れは上の鉛筆ボタンから。"
                  : embedMode === "select"
                    ? "部品選択モード: 連携口のある自作アプリなら既存の部品をつかんで移動先までドラッグして指示できる（タップ選択も可）。連携口がなければ四角で囲む形へ案内する。"
                    : "赤入れ中: ペン・ピン・部品配置ができる。指は移動・拡大。鉛筆をもう一度押すか「操作」を押すと戻る。"}
                保存はURLと線・ピンのみ（中身・スクロール位置は保存しない）。PNG書き出しに埋め込みの中身は入らない。
                {activeScreen.embedUrl && embedChecks[activeScreen.embedUrl]?.verdict === "blocked"
                  ? ` ${embedChecks[activeScreen.embedUrl]?.reason}`
                  : activeScreen.embedUrl && embedChecks[activeScreen.embedUrl]?.verdict === "unknown"
                    ? ` ${embedChecks[activeScreen.embedUrl]?.reason}`
                    : ""}
              </span>
            </>
          )}
          <button type="button" className={`${btn} text-[#fda4af]`} onClick={() => setDeleteScreenId(activeScreen.id)}>
            画面を削除
          </button>
        </div>
      ) : null}

          </div>
        )}

        {/* floating 操作 / 部品選択 toggle for URL embeds (v21: 赤入れ
            is not here — the pencil button enters/leaves writing mode) */}
        {activeScreen && bgKindOf(activeScreen) === "url" && !panelOpen && (
          <div
            className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 gap-1 rounded-full border border-[#334155] bg-[#16213a]/95 p-1 shadow-xl backdrop-blur"
            role="group"
            aria-label="埋め込み画面の操作モード切替"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-pressed={embedMode === "operate"}
              onClick={() => setEmbedMode("operate")}
              className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-semibold sm:px-3 sm:text-sm ${embedMode === "operate" ? "bg-[#2563eb] text-white" : "text-[#cbd5e1]"}`}
            >
              操作
            </button>
            <button
              type="button"
              aria-pressed={embedMode === "select"}
              onClick={() => setEmbedMode("select")}
              className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-semibold sm:px-3 sm:text-sm ${embedMode === "select" ? "bg-[#e11d48] text-white" : "text-[#cbd5e1]"}`}
            >
              部品選択
            </button>
            {/* v19: which app screen is showing right now. */}
            {bridge[activeScreen.id]?.appScreen && (
              <span
                className="flex max-w-[104px] items-center truncate px-1.5 text-[12px] font-medium text-[#93c5fd] sm:max-w-[200px]"
                role="status"
              >
                今: {screenStateLabel(bridge[activeScreen.id]?.appScreen ?? "", bridge[activeScreen.id]?.appState)}
                {bridge[activeScreen.id]?.stale ? "（確認中）" : ""}
              </span>
            )}
          </div>
        )}

        {/* screenshot screens: box an existing control to move it */}
        {activeScreen &&
          bgKindOf(activeScreen) === "screenshot" &&
          !panelOpen &&
          !moveDraft && (
            <div
              className="absolute left-1/2 top-2 z-20 -translate-x-1/2"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => startBoxed(activeScreen)}
                className="rounded-full border border-[#334155] bg-[#16213a]/95 px-4 py-2 text-sm font-semibold text-[#fda4af] shadow-xl backdrop-blur"
              >
                四角で囲んで移動指示
              </button>
            </div>
          )}

        {/* bridge status while picking: one-line pill in the top-left
            corner (v9), under the mode toggle. The diagnosis line shows
            only when the bridge failed (v8). */}
        {activeScreen &&
          bgKindOf(activeScreen) === "url" &&
          embedMode === "select" &&
          moveDraft?.source === "bridge" &&
          moveDraft.stage === "pick" &&
          (() => {
            const info = bridge[activeScreen.id] ?? emptyBridge;
            let targetOrigin = "（URL不明）";
            try {
              if (activeScreen.embedUrl) targetOrigin = new URL(activeScreen.embedUrl).origin;
            } catch {
              targetOrigin = "（URLの形が不正）";
            }
            // v18: folded to a small pill (user's 畳む, or auto-fold
            // while dragging); tap to reopen.
            if (guidanceFolded) {
              return (
                <button
                  type="button"
                  aria-expanded={false}
                  aria-label="指示パネルを開く"
                  className={`absolute left-2 top-14 z-20 flex max-w-[min(260px,calc(100vw-16px))] items-center gap-1.5 rounded-full border border-[#334155] bg-[#16213a]/97 py-1 pl-3 pr-2.5 text-left shadow-xl ${
                    dragActive ? "pointer-events-none" : ""
                  }`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setGuidanceCollapsed(false)}
                >
                  <span className="min-w-0 truncate text-[12px] font-semibold leading-5">
                    {info.status === "none"
                      ? "部品一覧が返ってこなかった"
                      : info.status === "ready" && !info.stale
                        ? moveDraft.addingMore
                          ? "もう1つ、つかんでドラッグ"
                          : `${info.appScreen ? `${screenStateLabel(info.appScreen, info.appState)}: ` : ""}部品をつかんでドラッグ`
                        : "部品一覧を待っている…"}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-[#93c5fd]">開く</span>
                </button>
              );
            }
            if (info.status === "none") {
              // v15: one short line + tiny buttons; the diagnosis text
              // folds behind 診断 so it never covers the frame by default.
              return (
                <div
                  className="absolute left-2 top-14 z-20 w-fit max-w-[min(360px,calc(100vw-16px))] rounded-2xl border border-[#334155] bg-[#16213a]/95 px-2.5 py-1.5 shadow-2xl backdrop-blur"
                  role="status"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <p className="text-[13px] font-semibold leading-5">
                    部品一覧が返ってこなかった。囲んで指示できる。
                  </p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    <button
                      type="button"
                      className="min-h-0 whitespace-nowrap rounded-full bg-[#2563eb] px-2.5 py-1.5 text-[11px] font-semibold leading-4 text-white"
                      onClick={() => startBoxed(activeScreen)}
                    >
                      四角で囲む
                    </button>
                    <button
                      type="button"
                      className={btnTiny}
                      onClick={() =>
                        requestBridgeComponents(activeScreen, { invalidate: true })
                      }
                    >
                      もう一度要求
                    </button>
                    <button
                      type="button"
                      className={btnTiny}
                      aria-expanded={bridgeDiagOpen}
                      onClick={() => setBridgeDiagOpen((v) => !v)}
                    >
                      診断
                    </button>
                    <button type="button" className={btnTiny} onClick={cancelMove}>
                      取り消し
                    </button>
                    <button
                      type="button"
                      className={btnTiny}
                      aria-expanded={true}
                      aria-label="指示パネルを畳む"
                      onClick={() => setGuidanceCollapsed(true)}
                    >
                      畳む
                    </button>
                  </div>
                  {bridgeDiagOpen && (
                    <p className="select-text break-all pt-1.5 font-mono text-[10px] leading-relaxed text-[#94a3b8]">
                      診断: 応答なし ／ 送信先 {targetOrigin} ／ このスペースのオリジン{" "}
                      {window.location.origin}
                      {info.readySeen ? " ／ ready受信あり" : " ／ ready未受信"} ／
                      最後のevent.origin{" "}
                      {info.lastEventOrigin || lastBridgeOrigin || "（まだ何も受けていない）"}
                      {" ／ 生メッセージ"}
                      {bridgeRawDiag.count}件
                      {bridgeRawDiag.count > 0 ? (
                        <>
                          {" ／ 最後の生メッセージ origin "}
                          {bridgeRawDiag.origin || "（空）"}
                          {" ／ type "}
                          {bridgeRawDiag.type === null
                            ? "（文字列でない／なし）"
                            : bridgeRawDiag.type || "（空文字）"}
                          {" ／ "}
                          {bridgeRawDiag.sourceScreenId === null
                            ? "source不一致"
                            : bridgeRawDiag.sourceScreenId === activeScreen.id
                              ? "source一致"
                              : "source別画面と一致"}
                          {" ／ "}
                          {bridgeRawDiag.discardReason
                            ? `捨てた理由 ${bridgeRawDiag.discardReason}`
                            : "捨てていない（照合通過）"}
                        </>
                      ) : (
                        " ／ 生メッセージはまだ届いていない"
                      )}
                    </p>
                  )}
                  {moveNotice && (
                    <p className="pt-1 text-[11px] text-[#fda4af]">{moveNotice}</p>
                  )}
                </div>
              );
            }
            return (
              <div
                className="absolute left-2 top-14 z-20 flex w-fit max-w-[calc(100vw-16px)] flex-wrap items-center gap-1 rounded-full border border-[#334155] bg-[#16213a]/95 py-1 pl-3 pr-1 shadow-xl backdrop-blur"
                role="status"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span className="text-[13px] font-semibold leading-5">
                  {info.status === "ready" && !info.stale
                    ? moveDraft.addingMore
                      ? "もう1つ、つかんでドラッグ"
                      : `${info.appScreen ? `${screenStateLabel(info.appScreen, info.appState)}: ` : ""}部品をつかんでドラッグ（タップ可）`
                    : "部品一覧を待っている…囲んでも選べる"}
                </span>
                {moveNotice && <span className="text-[11px] text-[#fda4af]">{moveNotice}</span>}
                {moveDraft.addingMore && (
                  <button
                    type="button"
                    className={btnTiny}
                    onClick={() =>
                      setMoveDraft({ ...moveDraft, stage: "dest", addingMore: false })
                    }
                  >
                    移動先の指定へ戻る
                  </button>
                )}
                <button type="button" className={btnTiny} onClick={cancelMove}>
                  取り消し
                </button>
                <button
                  type="button"
                  className={btnTiny}
                  aria-expanded={true}
                  aria-label="指示パネルを畳む"
                  onClick={() => setGuidanceCollapsed(true)}
                >
                  畳む
                </button>
              </div>
            );
          })()}

        {/* move-instruction guidance (v9, shrunk in v15): a small pill
            under the top bar — one short line (name + next step) plus a
            row of tiny buttons, never a wide panel over the frame. On
            URL embeds it sits below the mode toggle. The 見た目 adjust
            row starts folded and opens only from its button; the done
            stage adds name / comment inputs. Short text only; ids/roles
            stay in the saved feedback data, while v28 source
            identification (component name + path:line:col) shows as
            one small line when the bridge reports it. */}
        {moveDraft &&
          !(moveDraft.source === "bridge" && moveDraft.stage === "pick") &&
          (() => {
            const draftScreen = doc.screens.find((sc) => sc.id === moveDraft.screenId);
            const belowToggle = draftScreen && bgKindOf(draftScreen) === "url";
            const members = moveMembers(moveDraft);
            const names = members
              .map((m) => m.comp?.name || m.label.trim())
              .filter(Boolean)
              .join("・");
            // v28: source identification the bridge reported for the
            // picked control(s) — component name + file/path:line:col,
            // shown under the guidance line and saved on the feedback.
            // Empty when the app reports none (production): no line.
            const sourceLabels = members
              .map((m) => (m.comp ? sourceInfoLabel(m.comp) : ""))
              .filter(Boolean);
            // v16 instruction options + non-default small label.
            const instr = instrOf(moveDraft);
            const instrLabel = nonDefaultInstrLabel(instr);
            const patchInstr = (patch: Partial<InstrOptions>) =>
              setMoveDraft({ ...moveDraft, instr: { ...instr, ...patch } });
            const canSaveInstr = moveDraft.stage === "done" || (moveDraft.stage === "dest" && instr.actionType !== "move");
            // v15: one short line — component name + next step only.
            const guidance =
              moveDraft.stage === "origin"
                ? moveDraft.addingMore
                  ? "もう1つ囲む（ドラッグ）"
                  : "動かしたい部品を囲む（ドラッグ）"
                : moveDraft.stage === "dest"
                  ? instr.actionType !== "move"
                    ? `「${names || "部品"}」${instr.actionType === "text" ? "のテキスト変更" : instr.actionType === "hide" ? "を非表示" : "を削除"}`
                    : members.length > 1
                      ? `${members.length}つ（${names}）ドラッグか移動先タップ`
                      : `「${names || "部品"}」ドラッグか移動先タップ`
                  : members.length > 1
                    ? `${members.length}つ（${names}）→ 移動先（枠調整可）`
                    : `「${names || "部品"}」→ 移動先（枠調整可）`;
            const done = moveDraft.stage === "done";
            // v14 style trial row: single picked control only.
            const sd =
              members.length === 1 &&
              (moveDraft.stage === "dest" || done) &&
              moveDraft.origin
                ? (moveDraft.styleDraft ??
                  initialStyleDraft(moveDraft.origin, moveDraft.comp))
                : null;
            const patchStyle = (patch: Partial<StyleDraft>) => {
              if (!sd) return;
              const next = { ...sd, ...patch };
              setMoveDraft({
                ...moveDraft,
                styleDraft: next,
                dest: moveDraft.dest
                  ? { ...moveDraft.dest, w: next.w, h: next.h }
                  : moveDraft.dest,
              });
            };
            const curStyle = members[0]?.comp?.style;
            const hex = (v: string) =>
              /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : "#2563eb";
            // v15: diff computed once — it marks the folded 見た目 button
            // (●) and fills the 差分 line when the row is open.
            const styleDiff =
              sd && moveDraft.origin
                ? styleDiffFor(
                    moveDraft.origin,
                    moveDraft.dest ?? { ...moveDraft.origin, w: sd.w, h: sd.h },
                    curStyle,
                    sd,
                  )
                : null;
            const styleChanged = !!styleDiff && styleDiff.length > 0;
            // v18: folded to a small pill (user's 畳む, remembered on
            // this device, or auto-fold while dragging — release
            // restores the remembered state). Tap the pill to reopen;
            // comment/name/style state lives outside, so nothing typed
            // is lost by folding.
            if (guidanceFolded) {
              return (
                <button
                  type="button"
                  aria-expanded={false}
                  aria-label="指示パネルを開く"
                  className={`absolute left-2 z-20 flex max-w-[min(280px,calc(100vw-16px))] items-center gap-1.5 rounded-full border border-[#e11d48]/60 bg-[#16213a]/97 py-1 pl-3 pr-2.5 text-left shadow-xl ${
                    belowToggle ? "top-14" : "top-2"
                  } ${dragActive ? "pointer-events-none" : ""}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setGuidanceCollapsed(false)}
                >
                  <span className="min-w-0 truncate text-[12px] font-semibold leading-5">
                    {guidance}
                    {styleChanged || instrLabel ? " ●" : ""}
                  </span>
                  {moveNotice && (
                    <span className="shrink-0 text-[11px] text-[#fda4af]">{moveNotice}</span>
                  )}
                  <span className="shrink-0 text-[11px] font-semibold text-[#93c5fd]">開く</span>
                </button>
              );
            }
            return (
              <div
                // v15: small pill under the top bar (below the mode toggle
                // on embeds), shrink-to-fit, never a wide panel over the
                // frame. Only the done inputs / open 見た目 row widen it,
                // and even then it caps well inside the phone width.
                // v18: 畳む folds it to the small pill above; dragging
                // auto-folds it the same way.
                className={`absolute left-2 z-20 w-fit max-w-[min(430px,calc(100vw-16px))] rounded-2xl border border-[#e11d48]/60 bg-[#16213a]/97 px-2.5 py-1.5 shadow-2xl backdrop-blur ${
                  belowToggle ? "top-14" : "top-2"
                }`}
                role="status"
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate text-[13px] font-semibold leading-5">
                    {guidance}
                  </span>
                  {instrLabel && (
                    <span className="shrink-0 rounded-full bg-[#7c3aed]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#c4b5fd]">
                      {instrLabel}
                    </span>
                  )}
                  {moveNotice && (
                    <span className="shrink-0 text-[11px] text-[#fda4af]">{moveNotice}</span>
                  )}
                  <button
                    type="button"
                    className={`${btnTiny} ml-auto shrink-0`}
                    aria-expanded={true}
                    aria-label="指示パネルを畳む"
                    onClick={() => setGuidanceCollapsed(true)}
                  >
                    畳む
                  </button>
                </div>
                {sourceLabels.length > 0 && (
                  <div
                    className="max-w-[min(400px,calc(100vw-36px))] select-text truncate pt-0.5 font-mono text-[11px] leading-4 text-[#93c5fd]"
                    title={sourceLabels.join(" / ")}
                  >
                    {sourceLabels.join(" / ")}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  {canSaveInstr && (
                    <button
                      type="button"
                      className={btnTinyPrimary}
                      onClick={() => void saveMoveFeedback()}
                    >
                      要望として保存（担当 {ASSIGNEE_LABEL[assignee]}）
                    </button>
                  )}
                  {moveDraft.stage === "dest" && (
                    <button type="button" className={btnTiny} onClick={addAnotherMember}>
                      ＋もう1つ選ぶ
                    </button>
                  )}
                  {sd && (
                    <button
                      type="button"
                      className={styleOpen ? btnTinyPrimary : btnTiny}
                      aria-expanded={styleOpen}
                      onClick={() => setStyleOpen((v) => !v)}
                    >
                      見た目{styleChanged ? "●" : ""}
                    </button>
                  )}
                  {canSaveInstr && (
                    <button
                      type="button"
                      className={btnTiny}
                      onClick={() => addMoveToBundle(false)}
                    >
                      束に追加
                    </button>
                  )}
                  {(moveDraft.stage === "dest" || done) && (
                    <button
                      type="button"
                      className={instrOpen ? btnTinyPrimary : btnTiny}
                      aria-expanded={instrOpen}
                      onClick={() => setInstrOpen((v) => !v)}
                    >
                      詳細{instrLabel ? "●" : ""}
                    </button>
                  )}
                  {done && (
                    <>
                      <button type="button" className={btnTiny} onClick={copyMoveDraft}>
                        コピー
                      </button>
                      <button
                        type="button"
                        className={btnTiny}
                        onClick={() => {
                          const m = moveMembers(moveDraft)[0];
                          if (!m) return;
                          void savePartToLibrary({
                            name: m.comp?.name || m.label.trim() || moveDraft.label.trim() || "部品",
                            appName: m.comp?.appName || appName || name,
                            kind: m.source,
                            compType: "button",
                            text: m.comp?.name || m.label.trim() || moveDraft.label.trim(),
                            color: "",
                            w: Math.round(m.origin.w),
                            h: Math.round(m.origin.h),
                            componentId: m.comp?.id ?? "",
                            role: m.comp?.role ?? "",
                          });
                        }}
                      >
                        部品として保存
                      </button>
                    </>
                  )}
                  <button type="button" className={btnTiny} onClick={restartMove}>
                    選び直し
                  </button>
                  <button type="button" className={btnTiny} onClick={cancelMove}>
                    取り消し
                  </button>
                </div>
                {done && (
                  <div className="flex flex-wrap items-center gap-1 pt-1.5">
                    {members.some((m) => !m.comp) && (
                      <input
                        aria-label="囲んだ部品の名前"
                        {...FIELDS.saveSavedPart.name}
                        required={false}
                        value={
                          moveDraft.members?.find((m) => !m.comp)?.label ?? moveDraft.label
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          if (moveDraft.members) {
                            let updated = false;
                            setMoveDraft({
                              ...moveDraft,
                              label: v,
                              members: moveDraft.members.map((m) => {
                                if (!updated && !m.comp) {
                                  updated = true;
                                  return { ...m, label: v };
                                }
                                return m;
                              }),
                            });
                          } else {
                            setMoveDraft({ ...moveDraft, label: v });
                          }
                        }}
                        placeholder="部品名（例: 更新ボタン）"
                        className={`${inputCls} min-h-0 min-w-0 flex-1 basis-32 px-2.5 py-1`}
                      />
                    )}
                    <input
                      aria-label="移動指示のコメント"
                      {...FIELDS.createFeedback.body}
                      required={false}
                      value={moveComment}
                      onChange={(e) => setMoveComment(e.target.value)}
                      placeholder="コメント（任意）"
                      className={`${inputCls} min-h-0 min-w-0 flex-1 basis-36 px-2.5 py-1`}
                    />
                  </div>
                )}
                {instrOpen && (moveDraft.stage === "dest" || done) && (
                  <div
                    className="flex max-w-[min(400px,calc(100vw-36px))] flex-wrap items-center gap-1 pt-1.5 text-[11px] text-[#94a3b8]"
                    aria-label="指示の詳細"
                  >
                    {(
                      [
                        ["move", "移動"],
                        ["text", "テキスト変更"],
                        ["hide", "非表示"],
                        ["delete", "削除"],
                      ] as [InstrAction, string][]
                    ).map(([kind, label]) => (
                      <button
                        key={kind}
                        type="button"
                        aria-pressed={instr.actionType === kind}
                        className={instr.actionType === kind ? btnTinyPrimary : btnTiny}
                        onClick={() => patchInstr({ actionType: kind })}
                      >
                        {label}
                      </button>
                    ))}
                    {instr.actionType === "text" && (
                      <input
                        aria-label="新しいテキスト"
                        value={instr.newText}
                        maxLength={500}
                        onChange={(e) => patchInstr({ newText: e.target.value })}
                        placeholder="新しいテキスト"
                        className={`${inputCls} min-h-0 min-w-0 flex-1 basis-36 px-2.5 py-1`}
                      />
                    )}
                    <span className="w-full pt-0.5">変えてはいけない条件</span>
                    {KEEP_CONDITIONS.map((cond) => {
                      const on = instr.keepConditions.includes(cond);
                      return (
                        <button
                          key={cond}
                          type="button"
                          aria-pressed={on}
                          className={on ? btnTinyPrimary : btnTiny}
                          onClick={() =>
                            patchInstr({
                              keepConditions: on
                                ? instr.keepConditions.filter((c) => c !== cond)
                                : [...instr.keepConditions, cond],
                            })
                          }
                        >
                          {cond}
                        </button>
                      );
                    })}
                    <input
                      aria-label="意図（1行）"
                      value={instr.intent}
                      maxLength={300}
                      onChange={(e) => patchInstr({ intent: e.target.value })}
                      placeholder="意図を1行（例: 片手で押せるように）"
                      className={`${inputCls} min-h-0 min-w-0 flex-1 basis-full px-2.5 py-1`}
                    />
                    <button
                      type="button"
                      aria-pressed={instr.scopeWidth === "this"}
                      className={instr.scopeWidth === "this" ? btnTinyPrimary : btnTiny}
                      onClick={() => patchInstr({ scopeWidth: instr.scopeWidth === "this" ? "all" : "this" })}
                    >
                      この幅のみ
                    </button>
                    <button
                      type="button"
                      aria-pressed={instr.scopeTarget === "all-similar"}
                      className={instr.scopeTarget === "all-similar" ? btnTinyPrimary : btnTiny}
                      onClick={() =>
                        patchInstr({ scopeTarget: instr.scopeTarget === "all-similar" ? "one" : "all-similar" })
                      }
                    >
                      同種すべて
                    </button>
                    <button
                      type="button"
                      aria-pressed={instr.originGap === "keep"}
                      className={instr.originGap === "keep" ? btnTinyPrimary : btnTiny}
                      onClick={() => patchInstr({ originGap: instr.originGap === "keep" ? "collapse" : "keep" })}
                    >
                      元の空きはそのまま
                    </button>
                    <button
                      type="button"
                      aria-pressed={instr.stylePrecision === "exact"}
                      className={instr.stylePrecision === "exact" ? btnTinyPrimary : btnTiny}
                      onClick={() =>
                        patchInstr({ stylePrecision: instr.stylePrecision === "exact" ? "token" : "exact" })
                      }
                    >
                      生px厳守
                    </button>
                    <button type="button" className={btnTiny} onClick={() => setInstrOpen(false)}>
                      閉じる
                    </button>
                  </div>
                )}
                {sd && styleOpen && (
                  <div
                    className="flex max-w-[min(400px,calc(100vw-36px))] flex-wrap items-center gap-x-2 gap-y-1 pt-1.5 text-[11px] text-[#94a3b8]"
                    aria-label="見た目の試し変更"
                  >
                    <label className="flex items-center gap-1">
                      幅
                      <input
                        type="number"
                        aria-label="希望の幅px"
                        value={sd.w}
                        min={8}
                        max={2000}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) patchStyle({ w: Math.max(8, Math.round(v)) });
                        }}
                        className="min-h-0 w-14 rounded-md border border-[#334155] bg-[#0f172a] px-1.5 py-1 text-[13px] text-[#e2e8f0]"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      高さ
                      <input
                        type="number"
                        aria-label="希望の高さpx"
                        value={sd.h}
                        min={8}
                        max={2000}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) patchStyle({ h: Math.max(8, Math.round(v)) });
                        }}
                        className="min-h-0 w-14 rounded-md border border-[#334155] bg-[#0f172a] px-1.5 py-1 text-[13px] text-[#e2e8f0]"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      文字
                      <input
                        type="number"
                        aria-label="希望の文字サイズpx"
                        value={sd.fontSize}
                        min={8}
                        max={96}
                        placeholder={curStyle?.fontSize ?? "—"}
                        onChange={(e) => patchStyle({ fontSize: e.target.value })}
                        className="min-h-0 w-12 rounded-md border border-[#334155] bg-[#0f172a] px-1.5 py-1 text-[13px] text-[#e2e8f0]"
                      />
                      px
                    </label>
                    <label className="flex items-center gap-1">
                      余白
                      <input
                        type="number"
                        aria-label="希望の余白px"
                        value={sd.padding}
                        min={0}
                        max={200}
                        placeholder={curStyle?.padding ?? "—"}
                        onChange={(e) => patchStyle({ padding: e.target.value })}
                        className="min-h-0 w-12 rounded-md border border-[#334155] bg-[#0f172a] px-1.5 py-1 text-[13px] text-[#e2e8f0]"
                      />
                      px
                    </label>
                    <label className="flex items-center gap-1">
                      色
                      <input
                        type="color"
                        aria-label="希望の文字色"
                        value={hex(sd.color)}
                        onChange={(e) => patchStyle({ color: e.target.value })}
                        className="h-6 min-h-0 w-8 cursor-pointer rounded-md border border-[#334155] bg-[#0f172a] p-0.5"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      背景
                      <input
                        type="color"
                        aria-label="希望の背景色"
                        value={hex(sd.backgroundColor)}
                        onChange={(e) => patchStyle({ backgroundColor: e.target.value })}
                        className="h-6 min-h-0 w-8 cursor-pointer rounded-md border border-[#334155] bg-[#0f172a] p-0.5"
                      />
                    </label>
                    {(sd.color || sd.backgroundColor) && (
                      <button
                        type="button"
                        className="min-h-0 underline"
                        onClick={() => patchStyle({ color: "", backgroundColor: "" })}
                      >
                        色を戻す
                      </button>
                    )}
                    {styleChanged && styleDiff && (
                      <span className="w-full text-[#fda4af]">
                        差分: {styleDiffSummary(styleDiff)}
                      </span>
                    )}
                    {moveDraft.stage === "dest" && (
                      <>
                        <button
                          type="button"
                          className={btnTiny}
                          onClick={() => void saveStyleFeedback()}
                        >
                          見た目だけ保存
                        </button>
                        <button
                          type="button"
                          className={btnTiny}
                          onClick={() => addMoveToBundle(true)}
                        >
                          見た目を束に追加
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className={btnTiny}
                      onClick={() => setStyleOpen(false)}
                    >
                      閉じる
                    </button>
                    {done && moveDraft.dest && draftScreen && (
                      <span className="w-full">
                        距離:{" "}
                        {distancesSummary(
                          distancesFor(moveDraft.dest, frameOf(draftScreen), [
                            ...bridgeNeighbors(draftScreen).filter(
                              (n) => n.id !== moveDraft.comp?.id,
                            ),
                            ...draftScreen.components.map((n) => ({
                              id: n.id,
                              name: compLabel(n),
                              rect: n,
                            })),
                          ]),
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

        {/* lasso guidance pill (pen case hidden while lasso is active) */}
        {tool === "lasso" && !moveDraft && (
          <div
            className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#334155] bg-[#16213a]/95 py-1 pl-4 pr-1.5 shadow-xl backdrop-blur"
            role="status"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="whitespace-nowrap text-sm">
              ラッソ: 囲んで選択{selectionCount > 0 ? `（${selectionCount}件選択中）` : ""}
            </span>
            <button
              type="button"
              className="rounded-full bg-[#8b5cf6] px-3 py-1.5 text-sm font-semibold text-white"
              onClick={() => setTool("pen")}
            >
              終了
            </button>
          </div>
        )}

        {/* v14 指示束 bar: numbered items waiting on one screen */}
        {bundle && bundle.items.length > 0 && (
          <div
            className={`absolute bottom-safe-offset-16 left-2 z-20 flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-1.5 rounded-2xl border border-[#7c3aed]/70 bg-[#16213a]/97 px-3 py-1.5 shadow-2xl backdrop-blur transition-opacity ${dragVisual || draft ? "pointer-events-none opacity-40" : ""}`}
            role="status"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="text-sm font-semibold">
              指示束 {bundle.items.length}件
            </span>
            <span className="max-w-56 truncate text-xs text-[#94a3b8]">
              {bundle.items.map((item, i) => `${i + 1}.${item.label}`).join(" ")}
            </span>
            <button
              type="button"
              className="rounded-full bg-[#7c3aed] px-3 py-1 text-xs font-semibold text-white"
              onClick={() => void saveBundle()}
            >
              束として保存（担当 {ASSIGNEE_LABEL[assignee]}）
            </button>
            <button
              type="button"
              className={btnSmall}
              onClick={() =>
                setBundle((prev) =>
                  prev && prev.items.length > 1
                    ? { ...prev, items: prev.items.slice(0, -1) }
                    : null,
                )
              }
            >
              最後を外す
            </button>
            <button type="button" className={btnSmall} onClick={openBundlePackage}>
              AI用に出力
            </button>
            <button type="button" className={btnSmall} onClick={() => setBundle(null)}>
              破棄
            </button>
          </div>
        )}

        {/* v22 場所を見る pill: one short line + close, never covering
            the frame (marks themselves are on the frame). */}
        {placeView && (
          <div
            className={`absolute left-2 top-14 z-20 flex max-w-[calc(100vw-16px)] items-center gap-2 rounded-full border bg-[#16213a]/97 py-1 pl-3 pr-1.5 shadow-2xl backdrop-blur ${
              placeView.status === "failed"
                ? "border-[#e11d48]/70"
                : placeView.status === "shown"
                  ? "border-[#16a34a]/70"
                  : "border-[#334155]"
            }`}
            role="status"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="min-w-0 truncate text-[13px] font-semibold">{placeView.message}</span>
            <button
              type="button"
              aria-label="場所の印を閉じる"
              onClick={closePlaceView}
              className="min-h-0 shrink-0 whitespace-nowrap rounded-full bg-[#1e293b] px-2.5 py-1.5 text-[11px] font-medium leading-4 text-[#e2e8f0]"
            >
              閉じる
            </button>
          </div>
        )}

        {/* v14 実装後照合 pill: result of re-fetching the component list */}
        {verifyFeedbackId !== null &&
          (() => {
            const fb = feedbackList.find((x) => x.id === verifyFeedbackId);
            if (!fb) return null;
            const screen = doc.screens.find((sc) => sc.id === fb.screenId);
            const info = screen ? (bridge[screen.id] ?? emptyBridge) : emptyBridge;
            const lines =
              !screen || bgKindOf(screen) !== "url"
                ? ["URL埋め込み画面でだけ照合できる。"]
                : info.status !== "ready"
                  ? [
                      info.status === "none"
                        ? "部品一覧が返ってこなかった。照合できない。"
                        : "部品一覧を取り直している…",
                    ]
                  : verifyPatchText(fb, screen, info).lines;
            const patch =
              screen && bgKindOf(screen) === "url" && info.status === "ready"
                ? verifyPatchText(fb, screen, info)
                : null;
            return (
              <div
                className="absolute left-2 top-14 z-20 w-[min(360px,calc(100vw-16px))] rounded-2xl border border-[#2563eb]/70 bg-[#16213a]/97 px-3 py-2 shadow-2xl backdrop-blur"
                role="status"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <p className="text-sm font-semibold">実装後の照合</p>
                {lines.map((line, i) => (
                  <p key={i} className="pt-0.5 text-sm">
                    {line}
                  </p>
                ))}
                {patch && patch.text && (
                  <details className="pt-1.5">
                    <summary className="cursor-pointer text-xs font-semibold text-[#93c5fd]">
                      修正パッチ（ズレ{patch.offCount}件）
                    </summary>
                    <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words pt-1 text-xs leading-relaxed text-[#cbd5e1]">
                      {patch.text}
                    </pre>
                  </details>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {patch && patch.text && (
                    <>
                      <button
                        type="button"
                        className={btnSmall}
                        onClick={() =>
                          void copyTextToClipboard(patch.text).then((ok) =>
                            setNotice(ok ? "修正パッチをコピーした。" : "コピーできなかった。パッチを開いて手でコピーしてほしい。"),
                          )
                        }
                      >
                        パッチをコピー
                      </button>
                      <button
                        type="button"
                        className={btnSmall}
                        onClick={() => void saveVerifyPatch(fb)}
                      >
                        要望に残す
                      </button>
                    </>
                  )}
                  {screen && bgKindOf(screen) === "url" && (
                    <button
                      type="button"
                      className={btnSmall}
                      onClick={() => requestBridgeComponents(screen, { invalidate: true })}
                    >
                      部品一覧を取り直す
                    </button>
                  )}
                  <button
                    type="button"
                    className={btnSmall}
                    onClick={() => setVerifyFeedbackId(null)}
                  >
                    閉じる
                  </button>
                </div>
              </div>
            );
          })()}

        {/* オブジェクト panel (v9: icon-centred, narrow, collapsible to a
            small pill): right side, bottom-right on narrow screens. Only
            for placed components / strokes / hand-boxed frames — never
            while picking an existing bridge control (v8). */}
        {showObjectPanel && !dragVisual &&
          (() => {
            const multi = selectionCount > 1 || (selectedStrokeIds.length > 0 && !objectBox);
            const title = multi
              ? `${selectionCount}件選択中${selectedGroupId ? "（グループ）" : ""}`
              : objectBox
                ? objectBox === "origin"
                  ? `元の枠${moveDraft?.label.trim() ? `「${moveDraft.label.trim()}」` : ""}`
                  : "移動先の枠"
                : selectedComp
                  ? compLabel(selectedComp)
                  : "";
            const spot = `absolute z-20 right-2 ${
              objectBox
                ? "max-sm:bottom-safe-offset-3 sm:top-14"
                : "max-sm:bottom-safe-offset-32 sm:top-14"
            }`;
            if (objectPanelCollapsed) {
              return (
                <button
                  type="button"
                  aria-label={`オブジェクトパネルを開く（${title}）`}
                  title={title}
                  onClick={() => setObjectPanelCollapsed(false)}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`${spot} max-w-44 truncate rounded-full border border-[#334155] bg-[#16213a]/95 px-3 py-1 text-xs font-semibold text-[#cbd5e1] shadow-xl backdrop-blur`}
                >
                  {title || "オブジェクト"} ＋
                </button>
              );
            }
            const iconBtn =
              "flex-1 rounded-md bg-[#1e293b] px-0.5 py-1 text-center text-base leading-none text-[#e2e8f0] disabled:opacity-40";
            return (
              <div
                className={`${spot} w-44 rounded-2xl border border-[#334155] bg-[#16213a]/95 p-2 shadow-2xl backdrop-blur`}
                role="group"
                aria-label="オブジェクト"
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate text-xs font-bold">
                    {title}
                    {objectLocked ? " ・ ロック中" : ""}
                  </p>
                  <button
                    type="button"
                    aria-label="オブジェクトパネルを畳む"
                    title="畳む"
                    onClick={() => setObjectPanelCollapsed(true)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#1e293b] text-sm leading-none text-[#cbd5e1]"
                  >
                    −
                  </button>
                </div>
                {multi ? (
                  <>
                    <p className="pt-0.5 text-[11px] text-[#94a3b8]">
                      部品{selectedCompIds.length}・手描き{selectedStrokeIds.length}
                    </p>
                    <div className="grid grid-cols-2 gap-1 pt-1.5">
                      {selectedGroupId ? (
                        <button
                          type="button"
                          aria-label="グループ解除"
                          className={`${btnSmall} px-1`}
                          onClick={ungroupSelection}
                        >
                          解除
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={btnSmall}
                          disabled={selectionCount < 2}
                          onClick={groupSelection}
                        >
                          グループ化
                        </button>
                      )}
                      <button type="button" className={btnSmall} onClick={copySelection}>
                        コピー
                      </button>
                      <button type="button" className={btnSmall} onClick={duplicateSelection}>
                        複製
                      </button>
                      <button
                        type="button"
                        className={`${btnSmall} text-[#fda4af]`}
                        onClick={deleteSelection}
                      >
                        削除
                      </button>
                    </div>
                    {selectedCompIds.length > 0 && (
                      <button
                        type="button"
                        className="mt-1.5 w-full rounded-full bg-[#e11d48] px-2 py-1.5 text-xs font-semibold text-white"
                        onClick={() => void saveSelectionFeedback()}
                      >
                        要望として保存（担当 {ASSIGNEE_LABEL[assignee]}）
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex gap-1 pt-1.5" role="group" aria-label="背面・前面に移動">
                      {(
                        [
                          { dir: -2 as const, label: "最背面へ", glyph: "⤓" },
                          { dir: -1 as const, label: "背面へ", glyph: "↓" },
                          { dir: 1 as const, label: "前面へ", glyph: "↑" },
                          { dir: 2 as const, label: "最前面へ", glyph: "⤒" },
                        ]
                      ).map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          aria-label={b.label}
                          title={b.label}
                          onClick={() => zObject(b.dir)}
                          className={iconBtn}
                        >
                          {b.glyph}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1 pt-1" role="group" aria-label="整列">
                      {(
                        [
                          { kind: "left" as const, label: "左揃え", glyph: "⇤" },
                          { kind: "center" as const, label: "中央揃え", glyph: "↔" },
                          { kind: "right" as const, label: "右揃え", glyph: "⇥" },
                          { kind: "top" as const, label: "上揃え", glyph: "⤒" },
                          { kind: "middle" as const, label: "上下中央", glyph: "↕" },
                          { kind: "bottom" as const, label: "下揃え", glyph: "⤓" },
                        ]
                      ).map((b) => (
                        <button
                          key={b.kind}
                          type="button"
                          aria-label={b.label}
                          title={b.label}
                          disabled={objectLocked}
                          onClick={() => alignObject(b.kind)}
                          className={iconBtn}
                        >
                          {b.glyph}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1 pt-1.5">
                      <button
                        type="button"
                        className={`${btnSmall} flex-1 px-1`}
                        onClick={duplicateObject}
                      >
                        複製
                      </button>
                      <button
                        type="button"
                        className={`${btnSmall} flex-1 px-1 text-[#fda4af]`}
                        onClick={deleteObject}
                      >
                        削除
                      </button>
                      <button
                        type="button"
                        aria-pressed={objectLocked}
                        className={`flex-1 whitespace-nowrap rounded-full px-1 py-1 text-xs font-semibold ${
                          objectLocked
                            ? "bg-[#8b5cf6] text-white"
                            : "bg-[#1e293b] text-[#e2e8f0]"
                        }`}
                        onClick={toggleObjectLock}
                      >
                        {objectLocked ? "解除" : "ロック"}
                      </button>
                    </div>
                    <div className="flex gap-1 pt-1">
                      <button
                        type="button"
                        className={`${btnSmall} flex-1 px-1`}
                        onClick={() => (objectBox ? copyMoveDraft() : copySelection())}
                        disabled={!!objectBox && moveDraft?.stage !== "done"}
                      >
                        コピー
                      </button>
                      {!objectBox && selectedComp && (
                        <button
                          type="button"
                          aria-label="部品として保存"
                          className={`${btnSmall} flex-1 px-1`}
                          onClick={() =>
                            void savePartToLibrary({
                              name:
                                selectedComp.text.split("\n")[0]?.trim() ||
                                compLabel(selectedComp),
                              appName: selectedComp.libraryApp || appName || name,
                              kind: "placed",
                              compType: selectedComp.type,
                              text: selectedComp.text,
                              color: selectedComp.color ?? "",
                              w: Math.round(selectedComp.w),
                              h: Math.round(selectedComp.h),
                              componentId: selectedComp.sourceComponentId ?? "",
                              role: selectedComp.sourceRole ?? "",
                            })
                          }
                        >
                          部品保存
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

        {/* zoom level, bottom-left (tap to fit all screens) */}
        <button
          type="button"
          aria-label={`拡大率 ${Math.round(view.scale * 100)}%。タップで全体表示`}
          title="全体表示"
          onClick={() => fitView(doc.screens)}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-safe-offset-3 left-3 z-10 rounded-full border border-[#334155] bg-[#16213a]/92 px-3 py-1 font-mono text-xs text-[#cbd5e1] shadow-xl backdrop-blur"
        >
          {Math.round(view.scale * 100)}%
        </button>

      </div>

      {/* v16 AI投入パッケージ: numbered image + matching structured text */}
      {packageView && (
        <div className="fixed inset-0 z-50 bg-black/60" style={{ paddingBottom: BOTTOM_INSET }} role="dialog" aria-modal="true" aria-label="AI用パッケージ">
          <div className="absolute bottom-0 left-1/2 flex w-[min(560px,100vw)] -translate-x-1/2 flex-col rounded-t-3xl bg-[#16213a] shadow-2xl sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-3xl" style={{ maxHeight: `calc(92dvh - ${BOTTOM_INSET})` }}>
            <div className="flex items-center gap-2 border-b border-[#1e293b] px-4 py-3">
              <h2 className="flex-1 text-base font-bold">AI用パッケージ</h2>
              <button type="button" onClick={() => setPackageView(null)} className={btn}>
                閉じる
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <p className="text-xs leading-relaxed text-[#94a3b8]">
                番号入りの画像と、同番号の構造化テキストのセット。URL埋め込みの実画面は取り込めないので、画像は赤入れ・選択枠・番号のみ。
              </p>
              <details open className="pt-2">
                <summary className="cursor-pointer text-sm font-semibold text-[#93c5fd]">
                  構造化テキスト
                </summary>
                <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[#0f172a] px-3 py-2 text-xs leading-relaxed text-[#cbd5e1]">
                  {packageView.text}
                </pre>
              </details>
              <div className="flex flex-wrap gap-2 pb-safe pt-3">
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={() =>
                    void copyTextToClipboard(packageView.text).then((ok) =>
                      setNotice(ok ? "構造化テキストをコピーした。" : "コピーできなかった。テキストを開いて手でコピーしてほしい。"),
                    )
                  }
                >
                  テキストをコピー
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={() =>
                    void packageImageBlob()
                      .then((blob) => {
                        if (blob) download("mockup-lite-package.png", blob);
                      })
                      .catch((err) => setNotice(`画像を作れませんでした: ${err instanceof Error ? err.message : String(err)}`))
                  }
                >
                  画像を保存
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={() =>
                    void (async () => {
                      try {
                        const blob = await packageImageBlob();
                        if (!blob) return;
                        await navigator.clipboard.write([
                          new ClipboardItem({
                            "image/png": blob,
                            "text/plain": new Blob([packageView.text], { type: "text/plain" }),
                          }),
                        ]);
                        setNotice("画像とテキストをコピーした。");
                      } catch {
                        const ok = await copyTextToClipboard(packageView.text);
                        setNotice(
                          ok
                            ? "画像＋テキストのコピーはできなかったので、テキストだけコピーした。画像は「画像を保存」から。"
                            : "コピーできなかった。テキストと画像を別々に保存してほしい。",
                        );
                      }
                    })()
                  }
                >
                  画像＋テキストをコピー
                </button>
              </div>
              {notice && (
                <p role="status" className="pt-2 text-sm text-[#93c5fd]">
                  {notice}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* feedback sheet */}
      {feedbackOpen && (
        <div className="fixed inset-0 z-40 bg-black/50" role="dialog" aria-modal="true" aria-label="要望">
          <div className="absolute right-0 top-0 flex h-full w-[min(440px,100vw)] flex-col bg-[#16213a] shadow-2xl">
            <div className="flex items-center gap-2 border-b border-[#1e293b] px-4 pb-3 pt-safe">
              <h2 className="flex-1 pt-2 text-lg font-bold">要望</h2>
              <button type="button" onClick={() => setFeedbackOpen(false)} className={`${btn} mt-2`}>
                閉じる
              </button>
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
              style={{ paddingBottom: `calc(0.75rem + ${BOTTOM_INSET})` }}
            >
              <p className="rounded-xl bg-[#0f172a] px-3 py-2 text-sm leading-relaxed text-[#cbd5e1]">
                対象: {appName || name} ・ 担当 {ASSIGNEE_LABEL[assignee]}
                {activeScreen ? ` ・ 画面「${activeScreen.name}」` : " ・ 画面の指定なし"}
                {activeScreen && bgKindOf(activeScreen) === "url" && activeScreen.embedUrl
                  ? ` ・ 埋め込みURL ${activeScreen.embedUrl}`
                  : ""}
                {selectedComp ? ` ・ 部品 ${compLabel(selectedComp)}` : ""}
                {activeScreen && freshAppScreen(bridge[activeScreen.id])
                  ? ` ・ 今: ${freshScreenStateLabel(bridge[activeScreen.id])}`
                  : ""}
                {pendingPin
                  ? ` ・ ピン (${pendingPin.x}, ${pendingPin.y})${pendingPin.appScreen ? ` ・ ${screenStateLabel(pendingPin.appScreen, pendingPin.appState)}` : ""}${pendingPin.scrollX !== null && pendingPin.scrollY !== null ? ` ・ スクロール (${pendingPin.scrollX}, ${pendingPin.scrollY})` : ""}`
                  : ""}
              </p>
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setFeedbackOpen(false);
                    setEmbedMode("annotate");
                    setPinMode(true);
                  }}
                >
                  {pendingPin ? "ピンを置き直す" : "画面にピンを置く"}
                </button>
                {pendingPin && (
                  <button type="button" className={btn} onClick={() => setPendingPin(null)}>
                    ピンを外す
                  </button>
                )}
              </div>
              {/* v14 指示束: collect move/style/placed/pin instructions
                  on this screen and save them as one numbered row */}
              <div className="flex flex-wrap gap-2 pt-2">
                {pendingPin && (
                  <button type="button" className={btn} onClick={addPinToBundle}>
                    ピンを束に追加
                  </button>
                )}
                {activeScreen && activeScreen.components.length > 0 && (
                  <button type="button" className={btn} onClick={addPlacedToBundle}>
                    {selectedCompIds.length > 0
                      ? `選択中の部品${selectedCompIds.length}件を束に追加`
                      : "置いた部品を束に追加"}
                  </button>
                )}
                {activeScreen &&
                  moveDraft?.stage === "done" &&
                  moveDraft.screenId === activeScreen.id && (
                    <button
                      type="button"
                      className={btn}
                      onClick={() => addMoveToBundle(false)}
                    >
                      移動指示を束に追加
                    </button>
                  )}
              </div>
              {bundle && bundle.items.length > 0 && (
                <div className="mt-3 rounded-xl border border-[#7c3aed]/60 bg-[#0f172a] px-3 py-2">
                  <p className="text-sm font-semibold">
                    指示束 {bundle.items.length}件（番号順に保存される）
                  </p>
                  <ol className="list-none pt-1 text-sm leading-relaxed">
                    {bundle.items.map((item, i) => (
                      <li key={item.id}>
                        {i + 1}. {item.label}
                      </li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      className="rounded-lg bg-[#7c3aed] px-3 py-1.5 text-sm font-semibold text-white"
                      onClick={() => void saveBundle()}
                    >
                      束として保存する
                    </button>
                    <button type="button" className={btn} onClick={() => setBundle(null)}>
                      束を破棄
                    </button>
                  </div>
                </div>
              )}
              {activeScreen &&
                moveDraft?.stage === "done" &&
                moveDraft.screenId === activeScreen.id &&
                (() => {
                  const placements = buildMovePlacements(activeScreen, moveDraft, bridgeNeighbors(activeScreen), false, bridge[activeScreen.id]);
                  return placements.length > 0 ? (
                    <p className="mt-3 rounded-xl bg-[#0f172a] px-3 py-2 text-xs leading-relaxed text-[#fda4af]">
                      移動指示が要望に添付される（対象アプリ・画面・部品名・元の位置％→移動先％・担当{" "}
                      {ASSIGNEE_LABEL[assignee]}）。
                      <br />
                      {placementSummary({ placements } as unknown as Feedback)}
                    </p>
                  ) : null;
                })()}
              {activeScreen && activeScreen.components.length > 0 && (
                <p className="mt-3 rounded-xl bg-[#0f172a] px-3 py-2 text-xs leading-relaxed text-[#fda4af]">
                  この画面に置いた部品 {activeScreen.components.length} 件が要望に自動で添付される（種類・文字・色・大きさ・画面内の位置％・移動矢印）。
                  <br />
                  {placementSummary({
                    placements: buildPlacements(activeScreen, undefined, bridgeNeighbors(activeScreen), bridge[activeScreen.id]),
                  } as Feedback)}
                </p>
              )}
              <label className="block pt-3 text-sm text-[#94a3b8]">
                要望の内容
                <textarea
                  aria-label="要望の内容"
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  {...FIELDS.createFeedback.body}
                  rows={4}
                  placeholder="例: この上バーのボタン、右端に寄せてほしい。タップ範囲も広く。"
                  className={`${inputCls} mt-1.5 w-full leading-relaxed`}
                />
              </label>
              <button type="button" onClick={() => void submitFeedback()} className={`${btnPrimary} mt-2 w-full py-2.5 text-base`}>
                要望を保存する
              </button>
              {notice && (
                <p role="status" className="pt-2 text-sm text-[#93c5fd]">
                  {notice}
                </p>
              )}

              <div className="flex gap-2 pt-6" role="tablist" aria-label="要望の状態">
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedbackTab === "active"}
                  onClick={() => setFeedbackTab("active")}
                  className={feedbackTab === "active" ? btnPrimary : btn}
                >
                  対応待ち {activeFeedback.length}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedbackTab === "done"}
                  onClick={() => setFeedbackTab("done")}
                  className={feedbackTab === "done" ? btnPrimary : btn}
                >
                  対応済み {doneFeedback.length}
                </button>
              </div>
              <ul className="space-y-2.5 pb-6 pt-3">
                {(feedbackTab === "active" ? activeFeedback : doneFeedback).map((f) => (
                  <li key={f.id} className="rounded-xl bg-[#0f172a] px-3.5 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold text-white ${
                          f.status === "done"
                            ? "bg-[#16a34a]"
                            : f.status === "in_progress"
                              ? "bg-[#d97706]"
                              : f.status === "relayed"
                                ? "bg-[#2563eb]"
                                : "bg-[#e11d48]"
                        }`}
                      >
                        {STATUS_LABEL[f.status]}
                      </span>
                      <span className="text-xs text-[#94a3b8]">
                        {[f.screenName, f.componentLabel].filter(Boolean).join(" / ") || "場所の指定なし"}
                        {f.pinX !== null ? ` ・ ピン (${f.pinX}, ${f.pinY})` : ""} ・ {fmtDate(f.createdAt)}
                      </span>
                    </div>
                    {f.screenUrl && (
                      <p className="break-all pt-1.5 text-xs text-[#93c5fd]">埋め込みURL: {f.screenUrl}</p>
                    )}
                    <p className="whitespace-pre-wrap break-words pt-2 text-[15px] leading-relaxed">{f.body}</p>
                    {f.placements.length > 0 && (
                      <p className="break-words pt-1.5 text-xs leading-relaxed text-[#fda4af]">
                        置いた部品: {placementSummary(f)}
                      </p>
                    )}
                    {f.reply && (
                      <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-[#16213a] px-3 py-2 text-sm leading-relaxed text-[#93c5fd]">
                        Museからの返答: {f.reply}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-3">
                      <label className="flex items-center gap-1.5 text-xs text-[#94a3b8]">
                        状態
                        <select
                          aria-label={`要望${f.id}の状態`}
                          value={f.status}
                          onChange={(e) => void changeFeedbackStatus(f, e.target.value as FeedbackStatus)}
                          className="rounded-lg border border-[#334155] bg-[#16213a] px-2 py-1.5 text-sm text-[#e2e8f0]"
                        >
                          {(Object.keys(STATUS_LABEL) as FeedbackStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {f.screenId && (
                        <button type="button" className={btn} onClick={() => focusFeedback(f)}>
                          場所を見る
                        </button>
                      )}
                      {f.screenId &&
                        f.placements.some(
                          (pl) => pl.kind === "move" || pl.kind === "style",
                        ) && (
                          <button
                            type="button"
                            className={btn}
                            onClick={() => {
                              const screen = doc.screens.find(
                                (sc) => sc.id === f.screenId,
                              );
                              closePlaceView();
                              setVerifyFeedbackId(f.id);
                              setFeedbackOpen(false);
                              if (screen) {
                                setActiveScreenId(screen.id);
                                if (bgKindOf(screen) === "url") {
                                  requestBridgeComponents(screen, { invalidate: true });
                                }
                              }
                            }}
                          >
                            実装を照合する
                          </button>
                        )}
                      {f.placements.some((pl) => pl.bundleId) && (
                        <button type="button" className={btn} onClick={() => openSavedBundlePackage(f)}>
                          AI用パッケージ
                        </button>
                      )}
                      <button type="button" className={`${btn} text-[#fda4af]`} onClick={() => void removeFeedback(f)}>
                        削除
                      </button>
                    </div>
                  </li>
                ))}
                {(feedbackTab === "active" ? activeFeedback : doneFeedback).length === 0 && (
                  <li className="py-4 text-sm text-[#94a3b8]">
                    {feedbackTab === "active" ? "対応待ちの要望はない。" : "対応済みの要望はまだない。"}
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* target app settings */}
      {settingsOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" style={dialogBottomPad} role="dialog" aria-modal="true" aria-label="対象アプリ設定">
          <div className="w-full max-w-md rounded-2xl bg-[#16213a] p-5">
            <h2 className="text-lg font-bold">対象アプリ設定</h2>
            <p className="pt-1 text-sm text-[#94a3b8]">要望はこのアプリ・担当に紐付いてMuseへ渡る。</p>
            <label className="block pt-4 text-sm text-[#94a3b8]">
              アプリ名
              <input
                aria-label="対象アプリ名"
                value={metaDraft.appName}
                onChange={(e) => setMetaDraft({ ...metaDraft, appName: e.target.value })}
                {...FIELDS.updateProjectMeta.appName}
                placeholder={name}
                className={`${inputCls} mt-1 w-full`}
              />
            </label>
            <label className="block pt-3 text-sm text-[#94a3b8]">
              URL（任意）
              <input
                aria-label="対象アプリのURL"
                value={metaDraft.appUrl}
                onChange={(e) => setMetaDraft({ ...metaDraft, appUrl: e.target.value })}
                {...FIELDS.updateProjectMeta.appUrl}
                inputMode="url"
                placeholder="https://…"
                className={`${inputCls} mt-1 w-full`}
              />
            </label>
            <label className="block pt-3 text-sm text-[#94a3b8]">
              担当
              <select
                aria-label="担当"
                value={metaDraft.assignee}
                onChange={(e) => setMetaDraft({ ...metaDraft, assignee: e.target.value as Assignee })}
                className="mt-1 w-full rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 text-base text-[#e2e8f0]"
              >
                <option value="main">main</option>
                <option value="dev">dev（数学）</option>
                <option value="eng">eng（英語）</option>
              </select>
            </label>
            <div className="flex gap-2 pt-5">
              <button type="button" onClick={() => setSettingsOpen(false)} className={`${btn} flex-1 py-2.5`}>
                やめる
              </button>
              <button type="button" onClick={() => void saveMeta()} className={`${btnPrimary} flex-1 py-2.5`}>
                保存する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* delete screen confirm */}
      {deleteScreenId && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" style={dialogBottomPad} role="dialog" aria-modal="true" aria-label="画面削除の確認">
          <div className="w-full max-w-sm rounded-2xl bg-[#16213a] p-5">
            <p className="text-lg font-bold">
              「{doc.screens.find((s) => s.id === deleteScreenId)?.name}」を削除する？
            </p>
            <p className="pt-2 text-sm text-[#94a3b8]">部品・線・スクショ背景も消える。Undoで戻せる間は戻せる。</p>
            <div className="flex gap-2 pt-5">
              <button type="button" onClick={() => setDeleteScreenId(null)} className={`${btn} flex-1 py-2.5`}>
                やめる
              </button>
              <button
                type="button"
                onClick={() => deleteScreen(deleteScreenId)}
                className="flex-1 rounded-lg bg-[#e11d48] px-3 py-2.5 text-sm font-semibold text-white"
              >
                削除する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* prototype mode */}
      {prototype && protoScreen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#020617]" role="dialog" aria-modal="true" aria-label="試作モード">
          <div className="flex flex-wrap items-center gap-2 px-4 pb-2 pt-safe">
            <button
              type="button"
              disabled={prototype.stack.length === 0}
              onClick={() => {
                const stack = [...prototype.stack];
                const prev = stack.pop();
                if (prev) setPrototype({ screenId: prev, stack });
              }}
              className={`${btn} mt-2`}
            >
              ← 戻る
            </button>
            <p className="mt-2 flex-1 truncate text-center font-semibold">
              {protoScreen.name}
              <span className="ml-2 hidden text-xs font-normal text-[#64748b] sm:inline">
                {frameOf(protoScreen).label} {frameOf(protoScreen).w}×{frameOf(protoScreen).h} ・ 試作モード（編集はできない）
              </span>
            </p>
            <button type="button" onClick={() => setPrototype(null)} className={`${btnPrimary} mt-2`}>
              終了
            </button>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {(() => {
              const f = frameOf(protoScreen);
              const scale = Math.min((winSize.w - 24) / f.w, (winSize.h - 130) / f.h, 1.4);
              return (
                <div
                  className="absolute left-1/2 top-1/2 overflow-hidden bg-white shadow-2xl"
                  style={{
                    width: f.w,
                    height: f.h,
                    borderRadius: protoScreen.kind === "web" ? 10 : 32,
                    transform: `translate(-50%, -50%) scale(${scale})`,
                  }}
                >
                  {bgKindOf(protoScreen) === "screenshot" && bgUrls[protoScreen.id] && (
                    <img
                      src={bgUrls[protoScreen.id]}
                      alt={`${protoScreen.name}のスクリーンショット背景`}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      draggable={false}
                    />
                  )}
                  {[...protoScreen.components]
                    .sort((a, b) => a.z - b.z)
                    .map((comp) => {
                      const target = comp.targetScreenId
                        ? doc.screens.find((s) => s.id === comp.targetScreenId)
                        : null;
                      const style = { left: comp.x, top: comp.y, width: comp.w, height: comp.h, zIndex: comp.z };
                      return target ? (
                        <button
                          key={comp.id}
                          type="button"
                          aria-label={`${compLabel(comp)}を押して${target.name}へ`}
                          className="absolute p-0 text-left"
                          style={style}
                          onClick={() =>
                            setPrototype({ screenId: target.id, stack: [...prototype.stack, protoScreen.id] })
                          }
                        >
                          <ComponentFace comp={comp} />
                        </button>
                      ) : (
                        <div key={comp.id} className="absolute" style={style}>
                          <ComponentFace comp={comp} />
                        </div>
                      );
                    })}
                  <StrokeLayer
                    screen={protoScreen}
                    appScreen={bridge[protoScreen.id]?.appScreen ?? ""}
                    appState={bridge[protoScreen.id]?.appState ?? null}
                  />
                  <MoveArrowLayer screen={protoScreen} />
                </div>
              );
            })()}
          </div>
          <p className="px-4 pt-1 text-center text-xs text-[#64748b]" style={{ paddingBottom: `calc(0.25rem + ${BOTTOM_INSET})` }}>
            青い → の付いた部品（遷移先を設定した部品）をタップすると画面が切り替わる。
          </p>
        </div>
      )}
    </div>
  );
}

export function App() {
  const [openId, setOpenId] = useState<number | null>(null);
  // v22: feedback row to show in place right after opening its project
  // (場所を見る on the home feedback list).
  const [openPlaceFeedbackId, setOpenPlaceFeedbackId] = useState<number | null>(null);
  if (openId !== null) {
    return (
      <Editor
        key={openId}
        id={openId}
        initialPlaceFeedbackId={openPlaceFeedbackId}
        onBack={() => {
          setOpenId(null);
          setOpenPlaceFeedbackId(null);
        }}
      />
    );
  }
  return (
    <Home
      onOpen={(id, placeFeedbackId) => {
        setOpenId(id);
        setOpenPlaceFeedbackId(placeFeedbackId ?? null);
      }}
    />
  );
}

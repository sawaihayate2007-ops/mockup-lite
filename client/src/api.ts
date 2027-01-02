// GitHub版の api クライアント — スペース版 client/src/api.ts の差し替え。
//
// スペース版は @hatch/space-sdk の createActionClient でサーバ側アクション
// （server/src/actions.ts）を呼ぶ。GitHub Pages にはサーバがないので、
// 同じメソッド名・同じ引数・同じ戻り値の形のまま、保存先をこの端末の
// localStorage に置き換えたのがこのファイル。プロジェクト・要望・部品は
// 空から始まる（スペース版のデータは入っていない）。
//
// 下の zod スキーマ群（assigneeSchema 〜 parsePlacements）は、スペース版
// server/src/actions.ts から一字一句写したもの。検証とデフォルト値の
// 付け方がサーバ版と一致する。リクエスト用スキーマも actions.ts の
// request 定義を写してある。
//
// サーバでしかできないもの:
// - checkEmbedUrl: 埋め込み可否（X-Frame-Options / CSP）はブラウザから
//   読めないので verdict "unknown" を返す（URLの形と http(s) の確認だけ
//   サーバ版と同じ）。
// - seedInitialProjects / applyV3ScreenFix / applyV25GithubEmbed:
//   スペース側の一回きり投入用で、クライアントは呼ばないため置いていない。
// - スクリーンショットは blob の代わりに data URL で localStorage に
//   入る。端末の保存容量（目安5MB）が上限。

import { z } from "zod";

const assigneeSchema = z.enum(["main", "dev", "eng"]);
const feedbackStatusSchema = z.enum(["open", "relayed", "in_progress", "done"]);

const pointSchema = z.object({ x: z.number(), y: z.number() });

// v23 embedded-app state: the small screen a button opened (overlay),
// the selected tab, open panels (expanded) and inner scroll positions,
// by app-defined names only — never user data.
const appStateSchema = z.object({
  overlay: z.string().max(200).default(""),
  tab: z.string().max(200).default(""),
  expanded: z.array(z.string().max(200)).max(50).default([]),
  innerScroll: z
    .array(
      z.object({
        id: z.string().max(200),
        x: z.number(),
        y: z.number(),
      }),
    )
    .max(50)
    .default([]),
});

const componentSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum([
    "button",
    "iconbutton",
    "tab",
    "input",
    "heading",
    "body",
    "list",
    "tabbar",
    "card",
    "image",
    // Move-origin marker: semi-transparent ✕ frame placed where a control
    // currently is, with an arrow to the component it should move to
    // (linkedCompId). Placed over screenshots / URL embeds to say
    // "move this here" by layout instead of words.
    "origin",
  ]),
  text: z.string().max(2000),
  x: z.number(),
  y: z.number(),
  w: z.number().min(10).max(4000),
  h: z.number().min(10).max(4000),
  z: z.number().int(),
  targetScreenId: z.string().max(80).nullable(),
  // Accent color chosen for this component ("" / absent = type default).
  color: z.string().max(32).optional(),
  // For origin markers: id of the destination component the arrow points to.
  linkedCompId: z.string().max(80).nullable().optional(),
  // Locked via the オブジェクト panel: cannot be moved or resized.
  locked: z.boolean().optional(),
  // v8 group membership (multi-select / lasso grouping).
  groupId: z.string().max(80).optional(),
  groupLabel: z.string().max(200).optional(),
  // v8 library stamp: placed from a saved part (name + target app), and
  // for bridge picks the real component id / role it came from.
  libraryName: z.string().max(200).optional(),
  libraryApp: z.string().max(120).optional(),
  sourceComponentId: z.string().max(200).optional(),
  sourceRole: z.string().max(64).optional(),
});

// One placed component as attached to a feedback request: what it is and
// where it sits inside its screen, in pixels and as % of the frame, so the
// request stays readable even after the live document changes.
const placementSchema = z.object({
  compId: z.string().max(80),
  type: z.string().max(32),
  label: z.string().max(300),
  text: z.string().max(2000),
  color: z.string().max(32).default(""),
  screenId: z.string().max(80),
  screenName: z.string().max(200),
  screenKind: z.string().max(32),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  frameW: z.number(),
  frameH: z.number(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  xPct: z.number(),
  yPct: z.number(),
  wPct: z.number(),
  hPct: z.number(),
  centerXPct: z.number(),
  centerYPct: z.number(),
  // Move arrow (origin markers only): destination component and its center.
  linkedCompId: z.string().max(80).nullable().default(null),
  linkedLabel: z.string().max(300).default(""),
  toCenterXPct: z.number().nullable().default(null),
  toCenterYPct: z.number().nullable().default(null),
  // v6 move instruction for an existing control. kind "placed" is the v4
  // component snapshot; kind "move" means: move this existing control from
  // the rect above (x/y/w/h, % fields) to the destination rect below.
  // source "bridge": the control was picked in the embedded app via the
  // bridge protocol, so componentId/componentName/role and the app fields
  // identify it in the real code. source "boxed": the user drew a box
  // around it (screenshot, or a URL with no bridge); componentName is the
  // label they typed. Defaults keep pre-v6 rows parsing.
  kind: z.enum(["placed", "move", "style", "pin", "text", "hide", "delete"]).default("placed"),
  source: z.enum(["placed", "bridge", "boxed", "pin"]).default("placed"),
  componentId: z.string().max(200).default(""),
  componentName: z.string().max(300).default(""),
  role: z.string().max(64).default(""),
  appName: z.string().max(120).default(""),
  appVersion: z.string().max(64).default(""),
  appScreen: z.string().max(200).default(""),
  // v23 state the instruction was written in (null = not reported).
  appState: appStateSchema.nullable().default(null),
  appUrl: z.string().max(2000).default(""),
  toX: z.number().nullable().default(null),
  toY: z.number().nullable().default(null),
  toW: z.number().nullable().default(null),
  toH: z.number().nullable().default(null),
  toXPct: z.number().nullable().default(null),
  toYPct: z.number().nullable().default(null),
  // v8: meaning of the (snapped) destination / placed spot, e.g. 右下・中央.
  snapLabel: z.string().max(40).default(""),
  // v8 group move: members share groupId; groupSize says how many move
  // together, so the row reads as one "move these N together" instruction.
  groupId: z.string().max(80).default(""),
  groupLabel: z.string().max(200).default(""),
  groupSize: z.number().int().min(0).max(500).default(0),
  // v8 library stamp for parts placed from the saved-parts library.
  libraryName: z.string().max(200).default(""),
  libraryApp: z.string().max(120).default(""),
  // v14 code identification reported by the bridge (all optional in the
  // protocol): a stable CSS selector, the code-side component name and
  // the source file, so the implementing Muse finds the control in code
  // without searching by label. Stored on the row, never shown on screen.
  selector: z.string().max(500).default(""),
  codeComponentName: z.string().max(200).default(""),
  sourceFile: z.string().max(500).default(""),
  // v28 React Grab trial fields (optional; absent on production embeds).
  sourcePath: z.string().max(1000).default(""),
  sourceLine: z.number().int().min(0).max(1000000).nullable().default(null),
  sourceColumn: z.number().int().min(0).max(1000000).nullable().default(null),
  // v14 style trial diff: one entry per changed property. `from` is the
  // bridge-reported current value, or null when the bridge did not report
  // it (現在値不明 — never guessed); `to` is the desired value.
  styleDiff: z
    .array(
      z.object({
        property: z.string().max(64),
        from: z.string().max(120).nullable().default(null),
        to: z.string().max(120),
      }),
    )
    .max(20)
    .default([]),
  // v14 numeric distances of the destination (move) / placed rect:
  // px to each frame edge, plus the nearest neighbouring control on
  // each side (side is where the neighbour sits: 左/右/上/下).
  distances: z
    .object({
      left: z.number(),
      right: z.number(),
      top: z.number(),
      bottom: z.number(),
      neighbors: z
        .array(
          z.object({
            componentId: z.string().max(200).default(""),
            componentName: z.string().max(300).default(""),
            side: z.string().max(8),
            distance: z.number(),
          }),
        )
        .max(8)
        .default([]),
    })
    .nullable()
    .default(null),
  // v14 指示束: placements saved as one numbered bundle share bundleId;
  // bundleIndex is the 1-based marker number, bundleSize the item count.
  bundleId: z.string().max(80).default(""),
  bundleIndex: z.number().int().min(0).max(500).default(0),
  bundleSize: z.number().int().min(0).max(500).default(0),
  // v16 layout context reported by the bridge for the picked control:
  // its parent's layout mode and the neighbouring siblings, so the move
  // can be implemented inside the real layout instead of absolute px.
  layout: z
    .object({
      parentDisplay: z.string().max(64).default(""),
      parentFlexDirection: z.string().max(64).default(""),
      parentJustify: z.string().max(64).default(""),
      parentAlign: z.string().max(64).default(""),
      parentGap: z.string().max(64).default(""),
      parentPosition: z.string().max(64).default(""),
      prevSiblingId: z.string().max(200).default(""),
      prevSiblingName: z.string().max(300).default(""),
      nextSiblingId: z.string().max(200).default(""),
      nextSiblingName: z.string().max(300).default(""),
    })
    .nullable()
    .default(null),
  // v16 inferred structural position at the destination (which control
  // it sits before/after, alignment, human summary). Inference from the
  // known control rects; summary says 推定 when it is a guess.
  destAnchor: z
    .object({
      beforeId: z.string().max(200).default(""),
      beforeName: z.string().max(300).default(""),
      afterId: z.string().max(200).default(""),
      afterName: z.string().max(300).default(""),
      align: z.string().max(32).default(""),
      summary: z.string().max(300).default(""),
    })
    .nullable()
    .default(null),
  // v16 what happens to the vacated spot: collapse it or keep the gap.
  originGap: z.enum(["collapse", "keep"]).default("collapse"),
  // v16 more code identification from the bridge.
  className: z.string().max(1000).default(""),
  cssVars: z
    .array(z.object({ name: z.string().max(120), value: z.string().max(300) }))
    .max(24)
    .default([]),
  // How many elements the selector matches (null = not reported).
  selectorCount: z.number().int().min(0).max(100000).nullable().default(null),
  // v16 desired style values: exact px, or rounding to existing design
  // tokens is fine.
  stylePrecision: z.enum(["exact", "token"]).default("token"),
  // v16 apply scope: all viewport widths or only this frame width;
  // this one control or every similar one.
  scopeWidth: z.enum(["all", "this"]).default("all"),
  scopeTarget: z.enum(["one", "all-similar"]).default("one"),
  // v16 state recorded at save time: embedded app scroll position
  // (null = not reported) and its viewport size.
  scrollX: z.number().nullable().default(null),
  scrollY: z.number().nullable().default(null),
  viewportW: z.number().min(0).default(0),
  viewportH: z.number().min(0).default(0),
  // v16 keep-conditions (what must not change) and the one-line intent.
  keepConditions: z.array(z.string().max(64)).max(12).default([]),
  intent: z.string().max(300).default(""),
  // v16 kind "text": the replacement label text.
  newText: z.string().max(500).default(""),
});

const strokeSchema = z.object({
  id: z.string().min(1).max(80),
  tool: z.enum(["pen", "highlighter"]),
  color: z.string().min(1).max(32),
  width: z.number().min(0.5).max(80),
  points: z.array(pointSchema).min(1).max(20000),
  // v8: a stroke grouped with components moves with the group.
  groupId: z.string().max(80).optional(),
  // v19: embedded-app screen (bridge app.screen) the line was drawn
  // on; absent = frame-attached (pre-v19, or no screen name reported),
  // shown on every app screen. Present = shown only on that screen.
  appScreen: z.string().max(200).optional(),
  // v23: state the line was drawn in; absent/null = every state.
  appState: appStateSchema.nullable().optional(),
});

const screenSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(200),
  kind: z.enum(["iphone", "ipad", "web"]),
  // Portrait / landscape frame. Optional so older documents still parse;
  // absent means the kind's default (iphone/ipad portrait, web landscape).
  orientation: z.enum(["portrait", "landscape"]).optional(),
  x: z.number(),
  y: z.number(),
  // Blob key of an uploaded screenshot used as this screen's background.
  bgKey: z.string().max(200).nullable().default(null),
  // Which background shows: none / screenshot / live URL embed. Optional so
  // v1 documents (no bgKind) still parse; clients derive it from bgKey.
  bgKind: z.enum(["none", "screenshot", "url"]).optional(),
  // URL embedded live in this screen (iframe). Only the URL is saved, never
  // the embedded page's contents or scroll position.
  embedUrl: z
    .string()
    .max(2000)
    .refine((u) => /^https?:\/\//i.test(u), "http(s)のURLを入れてください")
    .nullable()
    .default(null),
  components: z.array(componentSchema).max(500),
  strokes: z.array(strokeSchema).max(5000),
});

const projectDataSchema = z.object({
  version: z.literal(1),
  screens: z.array(screenSchema).max(100),
});

type ProjectData = z.infer<typeof projectDataSchema>;

const feedbackSchema = z.object({
  id: z.number(),
  projectId: z.number().nullable(),
  projectName: z.string(),
  appName: z.string(),
  appUrl: z.string(),
  assignee: assigneeSchema,
  screenId: z.string().nullable(),
  screenName: z.string(),
  screenUrl: z.string(),
  componentId: z.string().nullable(),
  componentLabel: z.string(),
  pinX: z.number().nullable(),
  pinY: z.number().nullable(),
  pinFrameW: z.number().nullable(),
  pinFrameH: z.number().nullable(),
  placements: z.array(placementSchema),
  body: z.string(),
  status: feedbackStatusSchema,
  reply: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

function parseData(raw: string): ProjectData {
  const parsed = projectDataSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error("プロジェクトのデータ形式が壊れています");
  return parsed.data;
}

function parsePlacements(raw: string): z.infer<typeof placementSchema>[] {
  try {
    const parsed = z.array(placementSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

const emptyData: ProjectData = { version: 1, screens: [] };

// ---- 端末内ストア（スペース版の projects / feedback / saved_parts /
// blobs テーブルに相当） ----

interface ProjectRow {
  id: number;
  name: string;
  appName: string;
  appUrl: string;
  assignee: z.infer<typeof assigneeSchema>;
  data: string;
  createdAt: string;
  updatedAt: string;
}

interface FeedbackRow {
  id: number;
  projectId: number | null;
  projectName: string;
  appName: string;
  appUrl: string;
  assignee: z.infer<typeof assigneeSchema>;
  screenId: string | null;
  screenName: string;
  screenUrl: string;
  componentId: string | null;
  componentLabel: string;
  pinX: number | null;
  pinY: number | null;
  pinFrameW: number | null;
  pinFrameH: number | null;
  placements: string;
  body: string;
  status: z.infer<typeof feedbackStatusSchema>;
  reply: string;
  createdAt: string;
  updatedAt: string;
}

interface SavedPartRow {
  id: number;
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
  createdAt: string;
}

interface Store {
  projects: ProjectRow[];
  feedback: FeedbackRow[];
  savedParts: SavedPartRow[];
  screenshots: Record<string, string>;
  counters: { project: number; feedback: number; part: number };
}

const STORE_KEY = "mockup-lite-github:v1";

function loadStore(): Store {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Store>;
      return {
        projects: parsed.projects ?? [],
        feedback: parsed.feedback ?? [],
        savedParts: parsed.savedParts ?? [],
        screenshots: parsed.screenshots ?? {},
        counters: parsed.counters ?? { project: 0, feedback: 0, part: 0 },
      };
    }
  } catch {
    // 壊れた保存は空から始める。
  }
  return {
    projects: [],
    feedback: [],
    savedParts: [],
    screenshots: {},
    counters: { project: 0, feedback: 0, part: 0 },
  };
}

function saveStore(store: Store): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error("端末の保存容量がいっぱいで保存できませんでした");
  }
}

function feedbackOut(row: FeedbackRow): z.infer<typeof feedbackSchema> {
  return {
    id: row.id,
    projectId: row.projectId,
    projectName: row.projectName,
    appName: row.appName,
    appUrl: row.appUrl,
    assignee: row.assignee,
    screenId: row.screenId,
    screenName: row.screenName,
    screenUrl: row.screenUrl,
    componentId: row.componentId,
    componentLabel: row.componentLabel,
    pinX: row.pinX,
    pinY: row.pinY,
    pinFrameW: row.pinFrameW,
    pinFrameH: row.pinFrameH,
    placements: parsePlacements(row.placements),
    body: row.body,
    status: row.status,
    reply: row.reply,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---- リクエスト用スキーマ（server/src/actions.ts の request 定義の写し） ----

const createProjectRequest = z.object({
  name: z.string().trim().min(1, "名前を入れてください").max(120),
  appName: z.string().trim().max(120).default(""),
  appUrl: z.string().trim().max(500).default(""),
  assignee: assigneeSchema.default("main"),
});

const updateProjectMetaRequest = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1, "名前を入れてください").max(120),
  appName: z.string().trim().max(120).default(""),
  appUrl: z.string().trim().max(500).default(""),
  assignee: assigneeSchema.default("main"),
});

const createFeedbackRequest = z.object({
  projectId: z.number().int().positive().nullable(),
  projectName: z.string().max(120).default(""),
  appName: z.string().max(120).default(""),
  appUrl: z.string().max(500).default(""),
  assignee: assigneeSchema.default("main"),
  screenId: z.string().max(80).nullable().default(null),
  screenName: z.string().max(200).default(""),
  screenUrl: z.string().max(2000).default(""),
  componentId: z.string().max(80).nullable().default(null),
  componentLabel: z.string().max(300).default(""),
  pinX: z.number().nullable().default(null),
  pinY: z.number().nullable().default(null),
  pinFrameW: z.number().positive().nullable().default(null),
  pinFrameH: z.number().positive().nullable().default(null),
  placements: z.array(placementSchema).max(500).default([]),
  body: z.string().trim().min(1, "要望を書いてください").max(4000),
});

const saveSavedPartRequest = z.object({
  name: z.string().trim().min(1, "部品名を入れてください").max(200),
  appName: z.string().trim().max(120).default(""),
  kind: z.enum(["placed", "bridge", "boxed"]).default("placed"),
  compType: z.string().max(32).default("button"),
  text: z.string().max(2000).default(""),
  color: z.string().max(32).default(""),
  w: z.number().int().min(10).max(4000).default(200),
  h: z.number().int().min(10).max(4000).default(52),
  componentId: z.string().max(200).default(""),
  role: z.string().max(64).default(""),
});

function byNewest<
  T extends { id: number; createdAt?: string; updatedAt?: string },
>(key: "createdAt" | "updatedAt") {
  return (a: T, b: T) =>
    (b[key] ?? "").localeCompare(a[key] ?? "") || b.id - a.id;
}

// スペース版 api（createActionClient<typeof Actions>）と同じ呼び出し形。
export const api = {
  async listProjects(_args: Record<string, never>) {
    const store = loadStore();
    return {
      projects: [...store.projects].sort(byNewest("updatedAt")).map((row) => {
        let screenCount = 0;
        try {
          screenCount = parseData(row.data).screens.length;
        } catch {
          screenCount = 0;
        }
        return {
          id: row.id,
          name: row.name,
          appName: row.appName,
          appUrl: row.appUrl,
          assignee: row.assignee,
          screenCount,
          openFeedback: store.feedback.filter(
            (f) => f.projectId === row.id && f.status !== "done",
          ).length,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      }),
    };
  },

  async createProject(input: z.input<typeof createProjectRequest>) {
    const args = createProjectRequest.parse(input);
    const store = loadStore();
    const now = new Date().toISOString();
    const row: ProjectRow = {
      id: ++store.counters.project,
      name: args.name,
      appName: args.appName || args.name,
      appUrl: args.appUrl,
      assignee: args.assignee,
      data: JSON.stringify(emptyData),
      createdAt: now,
      updatedAt: now,
    };
    store.projects.push(row);
    saveStore(store);
    return { id: row.id };
  },

  async getProject(input: { id: number }) {
    const store = loadStore();
    const row = store.projects.find((p) => p.id === input.id);
    if (!row) throw new Error("プロジェクトが見つかりません");
    const data = parseData(row.data);
    const backgrounds: { screenId: string; url: string }[] = [];
    for (const screen of data.screens) {
      if (!screen.bgKey) continue;
      const url = store.screenshots[screen.bgKey];
      if (url) backgrounds.push({ screenId: screen.id, url });
    }
    return {
      project: {
        id: row.id,
        name: row.name,
        appName: row.appName,
        appUrl: row.appUrl,
        assignee: row.assignee,
        data,
        backgrounds,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
      feedback: store.feedback
        .filter((f) => f.projectId === input.id)
        .sort(byNewest("createdAt"))
        .map(feedbackOut),
    };
  },

  async saveProject(input: {
    id: number;
    name: string;
    data: z.input<typeof projectDataSchema>;
  }): Promise<{ ok: true; updatedAt: string }> {
    const name = z.string().trim().min(1).max(120).parse(input.name);
    const data = projectDataSchema.parse(input.data);
    const store = loadStore();
    const row = store.projects.find((p) => p.id === input.id);
    if (!row) throw new Error("プロジェクトが見つかりません");
    const now = new Date().toISOString();
    row.name = name;
    row.data = JSON.stringify(data);
    row.updatedAt = now;
    saveStore(store);
    return { ok: true, updatedAt: now };
  },

  async updateProjectMeta(
    input: z.input<typeof updateProjectMetaRequest>,
  ): Promise<{ ok: true }> {
    const args = updateProjectMetaRequest.parse(input);
    const store = loadStore();
    const row = store.projects.find((p) => p.id === args.id);
    if (!row) throw new Error("プロジェクトが見つかりません");
    row.name = args.name;
    row.appName = args.appName || args.name;
    row.appUrl = args.appUrl;
    row.assignee = args.assignee;
    row.updatedAt = new Date().toISOString();
    saveStore(store);
    return { ok: true };
  },

  async renameProject(input: { id: number; name: string }): Promise<{ ok: true }> {
    const name = z
      .string()
      .trim()
      .min(1, "名前を入れてください")
      .max(120)
      .parse(input.name);
    const store = loadStore();
    const row = store.projects.find((p) => p.id === input.id);
    if (row) {
      row.name = name;
      row.updatedAt = new Date().toISOString();
      saveStore(store);
    }
    return { ok: true };
  },

  async duplicateProject(input: { id: number }) {
    const store = loadStore();
    const row = store.projects.find((p) => p.id === input.id);
    if (!row) throw new Error("プロジェクトが見つかりません");
    const now = new Date().toISOString();
    const copy: ProjectRow = {
      id: ++store.counters.project,
      name: `${row.name} のコピー`.slice(0, 120),
      appName: row.appName,
      appUrl: row.appUrl,
      assignee: row.assignee,
      data: row.data,
      createdAt: now,
      updatedAt: now,
    };
    store.projects.push(copy);
    saveStore(store);
    return { id: copy.id };
  },

  async deleteProject(input: { id: number }): Promise<{ ok: true }> {
    const store = loadStore();
    store.projects = store.projects.filter((p) => p.id !== input.id);
    saveStore(store);
    return { ok: true };
  },

  async importProject(input: {
    name: string;
    appName?: string;
    appUrl?: string;
    assignee?: z.infer<typeof assigneeSchema>;
    data: z.input<typeof projectDataSchema>;
  }) {
    const args = createProjectRequest.parse(input);
    const data = projectDataSchema.parse(input.data);
    const store = loadStore();
    const now = new Date().toISOString();
    const row: ProjectRow = {
      id: ++store.counters.project,
      name: args.name,
      appName: args.appName || args.name,
      appUrl: args.appUrl,
      assignee: args.assignee,
      data: JSON.stringify(data),
      createdAt: now,
      updatedAt: now,
    };
    store.projects.push(row);
    saveStore(store);
    return { id: row.id };
  },

  async uploadScreenshot(input: {
    dataBase64: string;
    mimeType: "image/png" | "image/jpeg" | "image/webp";
  }) {
    const dataBase64 = z.string().min(1).max(12_000_000).parse(input.dataBase64);
    const ext =
      input.mimeType === "image/png"
        ? "png"
        : input.mimeType === "image/webp"
          ? "webp"
          : "jpg";
    const key = `screenshots/${Date.now()}-${Math.floor(Math.random() * 1e9)}.${ext}`;
    const url = `data:${input.mimeType};base64,${dataBase64}`;
    const store = loadStore();
    store.screenshots[key] = url;
    saveStore(store);
    return { key, url };
  },

  async deleteScreenshot(input: { key: string }): Promise<{ ok: true }> {
    if (!input.key.startsWith("screenshots/")) throw new Error("削除できないキーです");
    const store = loadStore();
    delete store.screenshots[input.key];
    saveStore(store);
    return { ok: true };
  },

  async listFeedback(input: {
    status?: "open" | "relayed" | "in_progress" | "done" | "active" | "all";
    projectId?: number;
    appName?: string;
    assignee?: z.infer<typeof assigneeSchema>;
  }) {
    const status = input.status ?? "open";
    const store = loadStore();
    return {
      feedback: [...store.feedback]
        .sort(byNewest("createdAt"))
        .filter((r) =>
          status === "all"
            ? true
            : status === "active"
              ? r.status !== "done"
              : r.status === status,
        )
        .filter((r) => input.projectId === undefined || r.projectId === input.projectId)
        .filter((r) => input.appName === undefined || r.appName === input.appName)
        .filter((r) => input.assignee === undefined || r.assignee === input.assignee)
        .map(feedbackOut),
    };
  },

  async createFeedback(input: z.input<typeof createFeedbackRequest>) {
    const args = createFeedbackRequest.parse(input);
    const store = loadStore();
    const now = new Date().toISOString();
    const row: FeedbackRow = {
      id: ++store.counters.feedback,
      projectId: args.projectId,
      projectName: args.projectName,
      appName: args.appName,
      appUrl: args.appUrl,
      assignee: args.assignee,
      screenId: args.screenId,
      screenName: args.screenName,
      screenUrl: args.screenUrl,
      componentId: args.componentId,
      componentLabel: args.componentLabel,
      pinX: args.pinX,
      pinY: args.pinY,
      pinFrameW: args.pinFrameW,
      pinFrameH: args.pinFrameH,
      placements: JSON.stringify(args.placements),
      body: args.body,
      status: "open",
      reply: "",
      createdAt: now,
      updatedAt: now,
    };
    store.feedback.push(row);
    saveStore(store);
    return { id: row.id };
  },

  async updateFeedback(input: {
    id: number;
    status?: z.infer<typeof feedbackStatusSchema>;
    reply?: string;
  }): Promise<{ ok: true }> {
    const store = loadStore();
    const row = store.feedback.find((f) => f.id === input.id);
    if (!row) throw new Error("要望が見つかりません");
    if (input.status !== undefined) row.status = input.status;
    if (input.reply !== undefined)
      row.reply = z.string().max(4000).parse(input.reply);
    row.updatedAt = new Date().toISOString();
    saveStore(store);
    return { ok: true };
  },

  async deleteFeedback(input: { id: number }): Promise<{ ok: true }> {
    const store = loadStore();
    store.feedback = store.feedback.filter((f) => f.id !== input.id);
    saveStore(store);
    return { ok: true };
  },

  async listSavedParts(_args: Record<string, never>) {
    const store = loadStore();
    return {
      parts: [...store.savedParts].sort(byNewest("createdAt")).map((r) => ({
        id: r.id,
        name: r.name,
        appName: r.appName,
        kind: r.kind,
        compType: r.compType,
        text: r.text,
        color: r.color,
        w: r.w,
        h: r.h,
        componentId: r.componentId,
        role: r.role,
        createdAt: r.createdAt,
      })),
    };
  },

  async saveSavedPart(input: z.input<typeof saveSavedPartRequest>) {
    const args = saveSavedPartRequest.parse(input);
    const store = loadStore();
    const row: SavedPartRow = {
      id: ++store.counters.part,
      name: args.name,
      appName: args.appName,
      kind: args.kind,
      compType: args.compType,
      text: args.text,
      color: args.color,
      w: args.w,
      h: args.h,
      componentId: args.componentId,
      role: args.role,
      createdAt: new Date().toISOString(),
    };
    store.savedParts.push(row);
    saveStore(store);
    return { id: row.id };
  },

  async deleteSavedPart(input: { id: number }): Promise<{ ok: true }> {
    const store = loadStore();
    store.savedParts = store.savedParts.filter((p) => p.id !== input.id);
    saveStore(store);
    return { ok: true };
  },

  async checkEmbedUrl(input: { url: string }): Promise<{
    verdict: "ok" | "blocked" | "unknown";
    reason: string;
  }> {
    const url = z.string().trim().min(1).max(2000).parse(input.url);
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return { verdict: "blocked", reason: "URLの形が正しくない。" };
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return { verdict: "blocked", reason: "http(s)のURLだけ埋め込める。" };
    }
    // 埋め込み可否のヘッダーはブラウザから読めない。分からないものは
    // 分からないと返す（映るかどうかは読み込み側の表示で分かる）。
    return {
      verdict: "unknown",
      reason: "この版では埋め込み可否を確認できない。映らない場合はスクリーンショット取り込みへ。",
    };
  },
};

export type ApiResponse<
  T,
  K extends keyof T,
> = T[K] extends (...args: never[]) => unknown
  ? Awaited<ReturnType<T[K]>>
  : never;

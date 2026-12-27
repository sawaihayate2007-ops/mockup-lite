// 型だけの置き場。App.tsx は `import type { Actions } from
// "../../server/src/actions"` して `actionFields<typeof Actions>()` と
// 型位置で参照する。GitHub版にサーバはないので、実体は
// client/src/api.ts の localStorage 実装で、その型を Actions として
// ここから渡す。この定数自体は実行時には使われない（App.tsx の
// import は type-only で、ビルド時に消える）。

import type { api } from "../../client/src/api";

export const Actions = null as unknown as typeof api;

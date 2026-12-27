// GitHub版の入口 — スペース版 client/src/main.tsx との違いは2点だけ。
// 1. QueryClient は @hatch/space-sdk の共有クライアントの代わりに自前で作る。
// 2. ルート div の hatch-space-root クラス（SDK側の安全領域・ヘッダー
//    オフセット用CSS）は SDK がいないので付けない。App 側の高さ計算は
//    CSS変数の既定値 0 でそのまま成立する（100dvh 全面）。
// bridge の設置と App の描画はスペース版と同じ。

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installBridgeResponder } from "./bridge";
import "./theme.css";

// Development-only bridge so an embedding parent (部品選択 mode) can list
// this app's controls. Remove before any public release; see bridge.ts.
installBridgeResponder();

const queryClient = new QueryClient();

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);

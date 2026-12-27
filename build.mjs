// GitHub Pages 用ビルド。client/src/main.tsx から assets/app.js と
// assets/app.css を作る。App.tsx / bridge.ts / theme.css はスペース版と
// 同じファイルで、@hatch/space-sdk の2つの import だけ shims/ の
// 差し替えへ向ける（App.tsx 自体は書き換えない）。

import { join } from "node:path";
import tailwind from "bun-plugin-tailwind";

const root = import.meta.dir;

const sdkShims = {
  name: "space-sdk-shims",
  setup(build) {
    build.onResolve({ filter: /^@hatch\/space-sdk\/client$/ }, () => ({
      path: join(root, "shims/space-sdk-client.ts"),
    }));
    build.onResolve({ filter: /^@hatch\/space-sdk\/fields$/ }, () => ({
      path: join(root, "shims/space-sdk-fields.ts"),
    }));
  },
};

const result = await Bun.build({
  entrypoints: [join(root, "client/src/main.tsx")],
  outdir: join(root, "assets"),
  naming: "app.[ext]",
  target: "browser",
  minify: true,
  define: {
    "process.env.NODE_ENV": '"production"',
  },
  plugins: [sdkShims, tailwind],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const output of result.outputs) {
  console.log(`${output.path} (${output.size} bytes)`);
}

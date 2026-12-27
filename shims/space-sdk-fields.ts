// @hatch/space-sdk/fields の actionFields マクロの差し替え（GitHub版
// ビルド時のみ）。スペース版ではサーバ側アクションの zod スキーマから
// 入力欄の制限（maxLength / required）をビルド時に生成する。GitHub版は
// サーバがないので、server/src/actions.ts の request スキーマにある
// 制限値をそのままここに写して返す。App.tsx が実際に使う欄だけを持つ。
//
// 値の出所（スペース版 server/src/actions.ts）:
// - createFeedback.body: trim().min(1).max(4000)
// - createFeedback.screenName: max(200)
// - createProject.name: trim().min(1).max(120) / appName: max(120) /
//   appUrl: max(500)
// - renameProject.name / saveProject.name / updateProjectMeta.name:
//   trim().min(1).max(120)
// - saveSavedPart.name: trim().min(1).max(200) / text: max(2000)
// - updateProjectMeta.appName: max(120) / appUrl: max(500)

interface FieldProps {
  maxLength: number;
  required?: boolean;
}

export function actionFields<T = unknown>(): {
  createFeedback: { body: FieldProps; screenName: FieldProps };
  createProject: { name: FieldProps; appName: FieldProps; appUrl: FieldProps };
  renameProject: { name: FieldProps };
  saveProject: { name: FieldProps };
  saveSavedPart: { name: FieldProps; text: FieldProps };
  updateProjectMeta: { name: FieldProps; appName: FieldProps; appUrl: FieldProps };
} {
  return {
    createFeedback: {
      body: { maxLength: 4000, required: true },
      screenName: { maxLength: 200 },
    },
    createProject: {
      name: { maxLength: 120, required: true },
      appName: { maxLength: 120 },
      appUrl: { maxLength: 500 },
    },
    renameProject: { name: { maxLength: 120, required: true } },
    saveProject: { name: { maxLength: 120, required: true } },
    saveSavedPart: {
      name: { maxLength: 200, required: true },
      text: { maxLength: 2000 },
    },
    updateProjectMeta: {
      name: { maxLength: 120, required: true },
      appName: { maxLength: 120 },
      appUrl: { maxLength: 500 },
    },
  };
}

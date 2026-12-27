// @hatch/space-sdk/client の差し替え（GitHub版ビルド時のみ）。
// App.tsx が使うのは bytesToBase64 だけ。スペース版SDKの同名関数と
// 同じ入出力（バイト列 -> base64文字列）で置き換える。

export function bytesToBase64(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

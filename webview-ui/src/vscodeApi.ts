interface VsCodeApi {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
}

declare function acquireVsCodeApi(): VsCodeApi;

let api: VsCodeApi | null = null;

export function getVsCodeApi(): VsCodeApi {
  if (!api) {
    if (typeof acquireVsCodeApi === 'function') {
      api = acquireVsCodeApi();
    } else {
      // Fallback para pruebas locales en navegador con npm run dev
      api = {
        postMessage: (msg) => console.log('[vscode.postMessage]', msg),
        getState: () => ({}),
        setState: () => {}
      };
    }
  }
  return api;
}
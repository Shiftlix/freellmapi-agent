# Contributing Translations

FreeLLMAPI Agent defaults to English (`en`) and automatically matches the user's VS Code display language (with an optional override in Settings).

Adding a new language requires **no TypeScript code changes**:

1. **VS Code manifests (`package.json`)**:
   Copy `package.nls.json` to `package.nls.<lang>.json` (e.g. `package.nls.fr.json`, `package.nls.pt-br.json`) and translate the values.

2. **Extension host notifications & modals (`l10n/`)**:
   Copy `l10n/bundle.l10n.json` to `l10n/bundle.l10n.<lang>.json` and translate the values (keep `{0}`, `{1}` placeholders intact).

3. **Chat UI (`webview-ui/src/locales/`)**:
   Copy `webview-ui/src/locales/en.json` to `webview-ui/src/locales/<lang>.json`, set `_meta.name` to your language's native name (e.g. `"Français"`, `"Português"`), and translate the keys. Vite automatically discovers the new file and adds it to the Language selector.

4. Run `npm run check-types && npm run compile` and open a Pull Request!
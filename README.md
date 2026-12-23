# FreeLLMAPI Agent for VS Code

An agentic AI coding assistant for Visual Studio Code powered by [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi), (Community VS Code extension compatible with FreeLLMAPI) featuring smart model routing, multi-provider failover, live workspace tools, per-conversation roles, and real-time token analytics.

## Features

- **Smart Model Grouping & Automatic Failover**
  - Select the model you want (e.g., *Gemini 3.5 Flash*, *Qwen 3.8 27B*, *GLM-4.7 Flash*) without locking yourself to a single provider.
  - Automatically retries across available providers on rate limits or temporary failures.
  - Built-in routing strategies: **Auto (Global)**, **Balanced**, **Smartest**, **Fastest**, **Most Reliable**, and **Fusion**.

- **Agentic Workspace Tools with Live Terminal**
  - Inspect files (`list_files`, `read_file`), create or update files (`write_file`), and run shell commands (`run_command`).
  - **Live VS Code Terminal (`FreeLLMAPI Agent`)**: Streams real-time command output in a reusable dedicated terminal tab with persistent history (supports `clear`, `Ctrl+L`, and *Clear Agent Terminal*).
  - **Inline Approvals**: Review file edits, sensitive file reads (`.env`, `.git`, keys), and shell commands directly inside the chat — with *Allow / Run*, *This chat*, *Always* (for exact safe commands), and *Reject* (stop immediately or send corrective feedback).

- **Per-Conversation Role & System Prompt**
  - Choose from 13 built-in localized roles (*General*, *Concise*, *Frontend*, *Backend*, *Full-Stack*, *SQL / DB*, *Security*, *Debug*, *Reviewer*, *Testing*, *Refactor*, *Performance*, *DevOps*) or write a custom System Prompt saved per conversation.

- **Conversations Sidebar**
  - Persistent conversation history stored locally in VS Code.
  - Search conversations, pin important chats, organize chats into collapsible folders via drag-and-drop, and rename or delete inline.

- **Rich Chat & Thinking Experience**
  - Collapsible live **Thinking / Reasoning** blocks (`reasoning_content`, `reasoning`, and `<think>` tags).
  - Full GitHub-Flavored Markdown rendering: tables, nested lists, task checklists, headings, inline code, and collapsible code cards with 1-click *Insert at cursor*, *Replace selection*, and *Copy*.
  - Attach files or images (`+`) and optionally attach the active editor file or selection (`📎`).

- **Statistics & Server Budget**
  - Track session token usage (input/output breakdown), token trend chart, per-model usage bars, and live provider/model availability from your FreeLLMAPI server.

- **Multi-Language Support (i18n)**
  - Defaults to English (`en`) and includes Spanish (`es`), automatically matching VS Code's display language (or selectable in Settings).

## Quick Start

1. Start your local **FreeLLMAPI** server (default `http://127.0.0.1:31415/v1` or `http://127.0.0.1:3001/v1`) and configure your provider API keys in FreeLLMAPI.
2. Open the **FreeLLMAPI Agent** icon in the VS Code Activity Bar.
3. Click the **Settings (⚙)** icon, click **Auto-detect** (or enter your Base URL and `freellmapi-...` API Key), and click **Save & connect**.

> **Tip:** Your API Key and optional Dashboard Token are stored encrypted in VS Code `SecretStorage`, never in plaintext `settings.json`.

## Commands

- `FreeLLMAPI: Open Agent Chat` — Focus the agent sidebar.
- `FreeLLMAPI: Send Selection to Agent` — Send selected editor code directly to the chat (also available from the editor right-click menu).
- `FreeLLMAPI: New Conversation` — Start a fresh conversation.
- `FreeLLMAPI: Refresh Server Metrics` — Refresh provider and quota statistics.
- `FreeLLMAPI: Clear Agent Terminal` — Clear the `FreeLLMAPI Agent` terminal screen and history.

## Extension Settings

- `freellmapi.baseUrl`: Base URL of the FreeLLMAPI server (`/v1`).
- `freellmapi.defaultMode`: Default routing strategy or model ID (`auto`, `auto:balanced`, `auto:smart`, `auto:fast`, `auto:reliable`, `fusion`, etc.).
- `freellmapi.enableTools`: Allow the agent to use workspace file and terminal tools.
- `freellmapi.language`: Override UI language (`auto`, `en`, `es`, etc.).

## Development

```bash
npm install
npm --prefix webview-ui install
npm run check-types
npm run compile

## Development

```bash
npm install
npm --prefix webview-ui install
npm run check-types
npm run compile
```

Press `F5` in VS Code to launch the Extension Development Host.

## Contributing & Translations

Community translations are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) to add a new language in a few minutes without modifying TypeScript code.

## License

[MIT](./LICENSE) © 2026 Shiftlix
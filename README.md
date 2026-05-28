# TodoBook

TodoBook is a Windows-first desktop todo surface built with Electron, React, TypeScript, and a SQLite-backed local store. It focuses on multiple floating `todobook` instances that can dock to screen edges, collapse into slim handles, and preserve in-place editing state.

## Workspace layout

- `apps/desktop-shell`: Electron main process, preload bridge, tray, window orchestration, and persistence.
- `apps/ui`: Shared React renderer for the manager window and book windows.
- `packages/core`: Domain models, defaults, template rules, clipboard formatting, export/import helpers, and docking math.
- `docs`: Architecture, runbook, decisions, and development log.

## Commands

```powershell
npm install
npm run dev
npm run test
npm run build
npm run release
```

If Electron fails to fetch from the default upstream in this network environment, the workspace postinstall script automatically falls back to `https://npmmirror.com/mirrors/electron/`.

## Scope for v1

- Local-only data
- Grouped tasks
- Multiple independent `todobook` windows
- Template system for settings plus optional task structure
- No cloud sync, reminders, attachments, or nested subtasks

## Release updates

`npm run release` builds a portable Windows package under `release/` and writes a `latest.json` update manifest. Upload the zip and manifest to the same GitHub Release, then set the app update source to the manifest URL.

## License

MIT

# Runbook

## Development

1. Install dependencies:
   - `npm install`
   - the workspace postinstall will auto-repair a missing Electron binary and uses `npmmirror` as the default fallback mirror
2. Start the renderer and Electron shell together:
   - `npm run dev`
3. Run domain tests:
   - `npm run test`
4. Run type checks:
   - `npm run typecheck`
5. Build the workspace:
   - `npm run build`

## Data location

- SQLite snapshot: under Electron `userData`, stored as `data/todobook.sqlite`
- JSON exports: chosen by the user through the manager window dialogs

## Manual validation focus

- Tray opens the manager window
- Creating a book spawns a floating frameless window
- Docking to each edge collapses into a slim rounded handle
- Reopening a docked book preserves the previous page and selected task
- Export/import restores templates and grouped task structure

# Architecture

## Runtime split

- Electron main process owns application lifecycle, tray, BrowserWindow instances, docking/collapse behavior, dialogs, clipboard writes, and persistence.
- Preload exposes a narrow bridge so renderers never touch raw Electron or window handles.
- React renderer renders two shells from the same bundle:
  - manager window
  - book window

## Data flow

1. Main process loads the SQLite snapshot from `data/todobook.sqlite`.
2. Main process publishes a full `AppSnapshot` to every renderer.
3. Renderers mutate data through IPC commands such as create/save/delete/apply template.
4. Main process persists the updated snapshot, syncs window properties, and re-broadcasts state.

## Persistence

- Backing engine: SQLite file managed through `sql.js`
- Schema: minimal snapshot table for v1 to keep the shape flexible while still meeting the SQLite requirement
- Export format: versioned JSON bundle for all books or a single selected book

## Window orchestration

- One hidden manager window reused through the tray
- One floating frameless window per `todobook`
- Dock detection and collapse expansion are computed in main through polling against `screen.getCursorScreenPoint()`
- Window UI state lives in the book entity so edit/settings pages survive hide/show and restarts

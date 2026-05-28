# Decisions

## 2026-05-25

### Chosen stack

- Electron + React + TypeScript + Vite
- No Rust or .NET dependency because the current machine has neither runtime ready for this workflow

### Persistence

- Use SQLite as the primary local store
- Implement v1 on top of a snapshot table instead of a normalized schema to keep the first shipping shape flexible
- Add JSON export/import from the same core snapshot model

### Product defaults

- System theme with glassmorphism styling
- Task click action defaults to opening detail/edit
- Templates can include settings and optional task structure, but never actual tasks
- Books support grouped tasks, not nested subtasks

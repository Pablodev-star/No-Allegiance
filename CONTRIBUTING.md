# Contributing to No Allegiance

Thanks for your interest! The project is in early development (see [ROADMAP.md](ROADMAP.md)), so the most useful contributions right now are:

- **Bug reports.** Include steps to reproduce, your browser and OS, and a screenshot if possible.
- **Feedback** on feel, readability and accessibility.
- **Focused pull requests** that fix bugs or polish existing Phase 1 features.

For larger features, please open an issue first. Many systems are already planned for specific phases.

## Setup

```bash
npm install
```

```bash
npm run dev
```

In development builds, run `devQuickStart()` in the browser console to jump straight into gameplay.

## Before opening a pull request

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

CI runs the same three steps.

## Code style

- TypeScript in **strict** mode. No `any` unless there is no alternative. Overriding methods use `override`.
- Two-space indentation and LF line endings (see `.editorconfig`).
- Keep systems small and explicit; the UI uses no framework on purpose (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).
- Content (dialogue, items, missions, tutorials) lives in `src/data/` as plain data.
- All player-facing text is **English**.
- UI must stay fully usable with only a keyboard or a gamepad. Every interactive element goes through `focusable()`.
- Respect the accessibility settings: reduce motion, reduce flashing, text speed and colour-blind modes.
- Add or update tests in `tests/` for logic changes.

## Commits

Use short, imperative commit subjects, for example `Add phone camera app` or `Fix map zoom clamping`.

## Originality

No Allegiance is an original game. Please don't contribute assets, names, characters, music or text copied from other games or media.

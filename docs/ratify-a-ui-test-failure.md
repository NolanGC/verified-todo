# Ratifying a UI test failure

Use this when `bun run test:ui` reports a frame that does not match its
OpenPencil spec. "Ratify" means: change the app's view so the pixels match
the design.

## The frame is always the source of truth

The OpenPencil frame is the spec. The app's `view()` must reproduce it. We
never edit the frame to make the test pass.

This rule is not a repair-only convention — it is the workflow direction for
**every** UI change, new state included:

- **The frame comes first.** To add or change a UI state (a loading state, a
  pending row, a failure path), model that state as a frame in
  `design/source/design.fig` *before* touching the app's view. Draw the
  frame the way the design should look; that drawing *is* the design
  decision.
- **The fixture is derived from the frame.** The model in
  `frontend/src/design/fixtures.ts` exists to feed the same data the frame
  shows into `view()`. When a fixture and a frame disagree, fix the fixture
  to match the frame — never adjust the frame to the app or the fixture.
- **The app reproduces the frame.** After the frame exists, implement (or
  ratify) `view()` so the rendered pixels match the exported spec. If
  `bun run test:ui` fails, the app is wrong, not the frame.

So the order of operations for a new UI state is:

1. Model the state as a frame in the OpenPencil document (via the MCP or the
   editor), and save `design/source/design.fig`.
2. Register the frame in `design/render.ts` (`VIEWPORTS`) and export the spec
   with `bun design/export.ts`.
3. Add the matching fixture to `frontend/src/design/fixtures.ts` — the model
   data the frame shows.
4. Implement or ratify `view()` until `bun run test:ui` passes for that
   frame.

## The loop

1. Run the test and find the failing frame:

   ```
   bun run test:ui
   ```

2. Open the diff image to see where the pixels differ:

   ```
   open design/out/px/diff-<key>.png
   ```

   Also useful: `spec-<key>.png` (the design) and `app-<key>.png` (what we
   render).

3. Read the design's markup. It's an HTML fragment exported from OpenPencil
   and is the source of truth for structure, sizes, spacing, and colors:

   ```
   design/spec/<key>.html
   ```

   Match your `view()` to that markup: the same elements, text, spacing,
   padding, colors, and font sizes.

4. Edit the corresponding view in `frontend/src/main.ts` (the `todosView`,
   `todoItemView`, `todoListView`, etc.). Use **pure StyleX**: every visual
   value goes in a `styles.*` entry (in the `stylex.create` block), referenced
   from the view with `...sx(h, styles.x)`.

5. Rebuild the stylesheet, then re-run:

   ```
   VITE_API_URL=http://localhost:8788 bun run --cwd frontend build:static && bun run test:ui
   ```

   The build is required because `render-app.ts` inlines the compiled StyleX
   CSS; without a rebuild the screenshot uses stale styles.

6. Repeat until the frame passes. Fix frames one at a time.

   `test:ui` allows a small tolerance (`AE_TOLERANCE_PCT` in
   `design/compare.ts`) rather than requiring literal 0px. Chromium renders a
   native `<input>`'s placeholder text with different sub-pixel antialiasing
   than plain text even given byte-identical CSS — a browser rendering-path
   quirk, confirmed by isolated repro, not something a style change can fix.
   If a frame still fails above that tolerance, the diff is real: keep
   ratifying, don't raise the tolerance to make it pass.

## Before you change anything

- **Read `docs/stylex.md` first.** It is the authoritative StyleX authoring
  guide (composition, conditional styles, media queries, defining
  constants/variables, and antipatterns). Any change you make must follow it.
  Keep it in context for the whole session.

## Rules for editing the view

- **Design for composability.** Solve the problem with the maximum reusability:
  build small, general StyleX entries you can combine rather than one-off
  styles. Prefer shared tokens (`colors.*`, `space.*`, `fontSize.*` from
  `tokens.stylex.ts`) and reusable style objects over literals, so a new frame
  is composed from existing pieces instead of re-declaring them.
- **No inline styles.** Every visual value lives in the StyleX block. No
  `h.Style({ ... })` literals in the view body.
- **No data in the style.** A style entry is a static object. It may not read
  `model`, a todo, or a count. Values derived from data (e.g. a done count, a
  disabled state) are decided in the view and passed as StyleX *keys*
  (`todo.completed && styles.done`), never inside the style object.
- **No branching in the view that changes what a style is.** Same pattern as
  above: pick between whole styles with `cond && styles.x`, do not compute a
  style.
- **Read the numbers off the markup.** Padding, gap, font size, line height,
  border width, color — copy them exactly from `design/spec/<key>.html`.
- **Keep the semantics.** Don't drop the `<label>`, ARIA labels, or roles to
  make pixels match; Scene tests (Tier 1) rely on them.

## Why this has no performance cost

`view()` is a pure function: same model in, same element tree out. StyleX
objects are static module-level constants, so re-renders re-use them; nothing
is rebuilt per render and no work is added to the update or patch phases.
A ratify change only alters what a pure function returns for a given input.
The slow-warning budgets (view 16ms, update 4ms, patch 8ms) are unaffected by
an edit that keeps style objects static.

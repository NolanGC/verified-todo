# Generated performance tests

Every declared edge in a transition table can carry deterministic performance
budgets. These are Tier 1 — hard gates, no browser, no clock. Wall-clock timing
is Tier 3 and never gates a build.

The rule: **assert on what the differ does, measure what the CPU does.**

## The three properties

### 1. Node count

Total VNodes after the transition, bounded per data class rather than globally.
`empty` gets a low ceiling, `many` (50 items) a higher one. Catches wrapper
inflation — a stray div per item shows up as +50, not as a vibe.

### 2. Patch size

Count of DOM mutations the differ emits for the transition. This is the
important one: it asserts that a *local* change stays local.

Editing → Saving on item #7, with 50 items:
patch size ≤ 3 (the row's own subtree)


A keying mistake or a broken memo makes the differ rebuild the whole list. This
fails loudly at 200 instead of surfacing as jank six months later. No timing test
finds that reliably; a mutation count finds it every run.

### 3. Lifecycle balance

Over a sequence of N transitions: acquires equal releases, mount starts equal
mount ends, subscription scopes opened equal scopes closed, and Model
collections stay bounded.

This is the memory property, expressed as counting rather than measurement. Heap
size is not asserted anywhere — `performance.memory` is unreliable, GC timing is
nondeterministic, and a "heap didn't grow" test flakes until everyone ignores CI.
What we actually care about is *boundedness*, and boundedness is countable.

Not implemented yet: this todo app currently has zero subscriptions and zero
`ManagedResource`s, so there's nothing to count. Adding it now would mean
inventing a resource just to test the harness. Add it the day this app
acquires its first one.

For a todo app this section may be nearly empty — likely zero subscriptions, zero
managed resources. Keep it anyway; it's the first thing a reviewer asks about for
a larger app.

## Tier placement

| Property | Deterministic | Gates CI |
|---|---|---|
| Node count | yes | yes |
| Patch size | yes | yes |
| Lifecycle balance | yes | yes |
| update/view/patch ms | no | **no** |

Node count and patch size are pure functions of the model and the view, so
they're identical on a laptop and on a scale-to-zero Fly machine. Wall-clock on
shared-CPU CI is noise — Foldkit's own docs warn that slow workers inflate those
measurements. Collected via `onSlow` with `thresholdOverrides` at 0 (which turns
it into a metrics tap rather than an exception reporter), charted, never asserted.

## Where they live

These are **Scene** tests, not Story. Story doesn't render, so there are no
VNodes to count. The perf assertions attach to the Scene test that already drives
the transition — we're observing a second thing about a run that was happening
anyway. There is no separate perf suite.

Node counting is a VNode walk via Scene's `tap`. Patch counting needs our own
wrapper around the vendored differ (`test/patchCounter.ts`) — Foldkit exposes
patch *duration*, not magnitude.

## What's generated and what isn't

**Generated:** one case per (declared edge × data class) that has a budget.

**Not generated:** the budgets themselves. Those are written once per edge by
hand and reviewed when they change.

This is deliberate. Inferring budgets from a baseline run would reintroduce
exactly the self-referential problem the Paper oracle exists to eliminate — it
would assert "same as last time" in a new tier. A budget that has to be raised is
a design question, and the diff should be visible in review.

Edges with no declared budget generate nothing. Don't budget everything. Budget
the edges where the list is large and the change is small, since that's where
locality silently breaks.

## Data classes

Declared per test, not per app. Today: `empty` (0 todos), `many` (100,000
todos), and `manyMounted` (2,000 todos) — see `frontend/tests/perf/dataClasses.ts`.

`many` exists to make node-count budgets fail against the current
unvirtualized `todoListView`: a 100k-row list is not something any real
budget tolerates rendering in full. `TodosData: Loading --GotTodos-->
Loaded [many]` measures ~667,000 VNodes against a 2,000 ceiling — expected
**red** until the todos list is virtualized (windowed rendering — only
mounting rows near the viewport). That failure is the point: it's a Tier 1
gate that catches "we render every row" the same run virtualization gets
removed, not six months later as reported jank.

`manyMounted` is a practical concession, not a scope reduction: patch-size
budgets need a real `patch()` call against a real DOM (see "Where they
live" below), and mounting 100,000 real nodes measured ~20 seconds —
intractable for a test suite. 2,000 nodes mounts in ~250ms and is still
~400x past any sane locality budget, so a full-list-rebuild regression is
caught just as reliably as it would be at 100,000; the detection power
doesn't scale with N once N is already orders of magnitude past the
budget. Node-count tests don't need a real DOM (`view()` alone, no mount),
so they use the full adversarial `many` scale cheaply.

## Implementation

- `frontend/tests/perf/vnodeCount.ts` — pure VNode-tree walk (node count).
- `frontend/tests/perf/patchCounter.ts` — mounts to a detached container,
  patches, and counts DOM mutations by instrumenting the methods foldkit's
  differ writes through (`appendChild`/`removeChild`/`insertBefore`,
  `setAttribute`/`removeAttribute`/`toggleAttribute`, `classList` mutators,
  the `textContent` setter). Foldkit ships no mutation-count instrumentation
  itself — only patch *duration*, via `slow`/`onSlow` (see `runtime.ts`) —
  so this is a from-scratch wrapper, not something reused from the runtime.
- `frontend/tests/perf/runPerfCase.ts` — drives `before → update(message) →
  after`, then checks the declared budget's kind against the render(s).
- `frontend/tests/perf/<name>.budgets.ts` — hand-authored, one file per
  machine, mirroring `tests/fills/<name>.fills.ts`.
- `frontend/scripts/gen-core.ts`'s `generatedPerfFiles()` — reads each
  machine's budgets and writes `frontend/tests/generated-perf/<name>.perf.gen.test.ts`.

Perf tests are generated into `tests/generated-perf/`, a **separate**
directory from `tests/generated/` (story tests) — not just a different file
suffix. `frontend/scripts/mutate.ts`'s killer suite runs `test:generated` and
requires it green as a precondition; a perf budget is allowed to be red
(that's the whole point of `many`). Mixing the two would let an
unimplemented virtualization backlog item block mutation testing. Run perf
tests explicitly: `bun run test:perf` (or `bun run --cwd frontend test:perf`).
`bun run test` / `test:generated` exclude `tests/generated-perf` for the
same reason.

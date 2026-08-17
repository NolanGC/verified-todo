# Responsiveness testing

How we lock in a snappy feel with deterministic tests, and where those tests
stop being able to help.

The rule: **a gesture must move pixels in the tick it was made, not one network
round trip later.**

## Why performance budgets can't do this

Every budget in [generated-performance-tests.md](./generated-performance-tests.md)
is a *ceiling* on work: node count after a transition, DOM mutations per patch.
Ceilings answer "is this doing too much?"

Snappiness is the opposite question. It is a *floor*: "is this doing anything
at all, yet?" And a ceiling is satisfied perfectly by doing nothing.

This is not theoretical. Making delete pessimistic — dropping the optimistic
hide so the row only disappears once the server confirms — was measured against
the full suite:

| Suite | Result |
| --- | --- |
| Generated perf (6) | **all 6 passed** |
| Generated story (14) | 1 failed |
| Hand-written (17) | 1 failed |

The perf tests did not merely tolerate the regression. `Viewing --ClickedDelete
--> Deleting` has a ceiling of 40 mutations; the pessimistic version scored
**0**, comfortably the best result it can produce. Removing the responsiveness
improved the performance metric.

Under a ceiling-only regime, the metric is anti-correlated with the thing we
care about. That is the whole reason floors exist.

## What's generated

A patch-size budget is two-sided. `max` is the locality ceiling; the optional
`min` is the responsiveness floor:

```ts
"TodoRow: Viewing --ClickedToggle--> Toggling [manyMounted]": {
  budget: { kind: "patchSize", dataClass: "manyMounted", max: 40, min: 1 },
  before: () => dataClasses.manyMounted.build(),
  message: () => ClickedToggle({ id: target.id, completed: !target.completed }),
},
```

It rides the existing generator — same file, same key format, same edge
validation, one case per (edge × data class). `runPerfCase` renders before and
after and asserts `min <= mutations <= max`.

It stays Tier 1: deterministic, no browser, no clock. It can gate CI.

### Which edges get a floor

Only edges a **user triggers directly** — the ones whose message originates in
an `OnClick`/`OnSubmit`/`OnInput` handler. Server-response edges (`GotTodos`,
`DeletedTodo`, `FailedMutateTodo`) get no floor: they arrive whenever the
network says so, and some legitimately change nothing visible. `Deleting
--DeletedTodo--> Gone` measures 0 mutations *by design*, because the optimistic
hide already happened at click time.

A guard that correctly rejects the gesture gets no floor either. `Idle
--SubmittedNewTodo--> Saving [guard None]` is the empty-title case, which is
supposed to be inert; demanding feedback there would require the app to react
to a submission it was right to ignore.

The distinction is a judgment call, so it's declared by hand, consistent with
the rest of the perf system: **codegen decides which cases exist, a human
supplies the number.**

### Floors must act on a row the user can see

This one cost a debugging round and is easy to get wrong. Ceilings and floors
want *opposite* targets, so a virtualized list needs two:

- A **ceiling** wants an off-screen row (mid-list), to prove that a change far
  from the viewport stays far from the viewport.
- A **floor** wants an on-screen row, because it is modelling a gesture, and a
  user can only click what's rendered.

Point a floor at a mid-list row under `VirtualList` and it measures zero
mutations no matter how optimistic the handler is — the model changed, the
window didn't. The test then passes or fails for reasons unrelated to
responsiveness. `todoRow.budgets.ts` keeps both `target` and `visibleTarget`
for exactly this reason.

## What the floor cannot lock in

`mutations > 0` is necessary, not sufficient. Four gaps, in rough order of how
often they bite:

**1. Feedback that isn't the feedback you wanted.** This one was real, and the
floor sailed straight past it. Create used to score 10 mutations on submit —
all ten of them the "Saving…" spinner appearing. The list still read

```
after SubmittedNewTodo("Buy milk"):
  newTitle:  "Buy milk"                        ← still sitting in the input
  onScreen:  ["Saving…", "Nothing to do yet."] ← you just added one
```

A count of 10 is indistinguishable from a count of 10 that inserted the row.
Creation is optimistic now, and the assertion that pins it is a story fill
checking *content* — the submitted title is present and the input is clear —
not a number. Counters can't do this; stop trying to make them.

**2. Rollback.** Optimistic updates are a promise that can be broken. Every
optimistic path needs a failure path that restores the old state and says why —
see the `Deleting --FailedDeleteTodo--> Viewing` fill. A floor measures the
happy path only; it cannot tell you the sad path leaves the UI lying.

**3. Feedback that arrives but is wrong.** An optimistic toggle that writes the
*server's* eventual value rather than the user's intended one still moves
pixels. Correctness of the optimistic value is a story-fill assertion.

**4. Real-world jank.** Layout shift, dropped frames during scroll, input
latency under load, animation stutter. None of this is visible to a VNode diff.
That's Tier 3 — wall-clock, real browser, never gates a build.

## Optimism is not free — keep the ceiling

Adding an optimistic row is a change to the view, and view changes can be
structural. The first implementation of the pending create row rendered it by
wrapping the list in a new container element:

```
list()   →   div([ list(), pendingRow ])
```

That changes the element sitting at the list's position, so the differ tore
down and rebuilt the entire `VirtualList`: **1,705 mutations**, up from a
handful. Rendering the row as a *sibling* that alternates with `h.empty`
leaves the list's subtree untouched: **70**.

Nothing about that regression is visible to a floor — feedback was produced
either way, and plenty of it. The ceiling on the very same measurement is what
caught it, which is the argument for keeping budgets two-sided rather than
replacing ceilings with floors.

## How to supplement

In order of value per unit effort:

1. **Give every user-initiated edge a floor.** Cheap, generated, catches the
   entire class of "wired the command but forgot the model."
2. **Fill the story test for every optimistic edge and its failure edge.** The
   floor says something happened; the fill says the right thing happened, and
   that it gets undone correctly when the server refuses.
3. **Keep the ceiling too.** Optimism that rebuilds the whole list is its own
   bug. The two-sided budget is deliberately two-sided.
4. **Tier 3 for the rest.** Measure it, chart it, never gate on it.

## The ladder

An interaction is snappy when, in order:

1. It changes the model in the same `update` call as the gesture — **floor**
2. It changes only what it should — **ceiling**
3. It changes the *right* thing — **story fill**
4. It restores correctly on failure — **story fill, failure edge**
5. It renders without jank — **Tier 3**

Rungs 1–3 are cheap and deterministic. Most "the app feels sluggish" complaints
are a missing rung 1.

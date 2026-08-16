# What the performance-test properties teach us, and how to supplement them

`docs/generated-performance-tests.md` specifies the mechanism: node count,
patch size, and lifecycle balance, generated one case per (declared edge ×
data class) that has a hand-authored budget. This doc is the lesson learned
building that — what each property actually catches, what it can't, and
where hand-written tests need to pick up past the generator's edge.

## The three properties, with real numbers

### Node count teaches you your render footprint scales with your data

It answers one question: *for this model, how big is the tree `view()`
produces?* Nothing about how it got there, nothing about what changed —
just the size of the result.

What it caught, immediately, on this app:

```
TodosData: Loading --GotTodos--> Loaded [many]
node count 666686 exceeds budget 2000 (data class: many)
```

100,000 todos in, 666,686 VNodes out — because `todoListView` maps every
todo to a `<li>` unconditionally. No amount of correct keying, correct
diffing, or a fast CPU fixes that: the tree itself is the problem, before a
single patch runs. This is the property that forces virtualization, and
it's the only one of the three that would (patch size and lifecycle
balance are both about *change*, not steady-state size — a virtualized and
an unvirtualized list could have identical patch-size behavior for a
single toggle while differing by 600,000 nodes in what's actually mounted).

### Patch size teaches you whether a small change stays small

It answers: *given this transition, how many DOM operations did the differ
actually perform?* This is a different axis entirely from node count — a
huge tree can still patch cheaply if the change is local, and a small tree
can rebuild itself entirely on a change that should have been a no-op.

What it showed on this app, all against a 2,000-row list (`manyMounted`):

| Transition | Mutations | What that tells you |
|---|---|---|
| Toggle one item | 21 | Local — proportional to one row, not the list |
| Optimistically hide one item (`ClickedDelete`) | 1 | About as cheap as a DOM change gets |
| Confirm a delete that's already hidden (`DeletedTodo`) | 0 | The differ correctly sees no visible change |
| Append one item while clearing the compose input (`CreatedTodo`) | 69 | Two regions changing at once, still tiny vs. 2,000 |

None of these numbers are impressive on their own — the point is they're
*flat regardless of list size*, which is exactly what `h.keyed("li")` on
`todoItemView` buys you. Patch size is the property that would have caught
it if that keying were missing or broken: a keying bug doesn't announce
itself as "21 mutations became 40" — it announces itself as "21 mutations
became 4,000," because the differ falls back to rebuilding siblings it can
no longer match up. Node count would never see this bug (the *steady-state*
tree is identical either way); only patch size sees it, because it's about
the differ's behavior *during* a transition.

This is also why patch size needed its own, smaller data class
(`manyMounted`, 2,000 rows) instead of reusing `many`: it requires an actual
`patch()` call against a real mounted DOM, and mounting 100,000 real nodes
measured ~20 seconds. That's a real constraint, not a shortcut — a
full-list-rebuild regression is exactly as visible at 2,000 rows (blowing a
budget of ~20 by 100x) as it would be at 100,000. The *scale* it needs to
prove locality is much smaller than the scale it takes to force
virtualization.

### Lifecycle balance teaches you whether a session is bounded

Not implemented yet — this app has zero subscriptions and zero
`ManagedResource`s — but the property is worth stating precisely because
it's the one most projects skip until it's expensive to add. It answers:
*over a sequence of N transitions, does every acquire have a release?* Not
"is the heap small" (unmeasurable reliably) but "did we open exactly as
many scopes as we closed" (exactly countable). The day this app gets a
websocket subscription, a polling interval, or anything with a teardown, this
is the property that would catch "we resubscribe on every re-render and
never unsubscribe" — a bug that node count and patch size are both
structurally blind to, because it's not about the tree or the diff, it's
about side channels the view doesn't touch at all.

### Wall-clock is real, and deliberately not a gate

`onSlow` with `thresholdOverrides` at 0 turns Foldkit's own slow-phase
reporting into a metrics tap — every `update`/`view`/`patch` duration,
unfiltered. It's the only one of the four properties that measures the CPU
directly instead of counting what the CPU produced, which is exactly why it
can't gate a build: shared-CPU CI is noisy, a laptop and a scale-to-zero
worker disagree by design, and a flaky "sometimes 9ms sometimes 40ms" test
gets muted within a month. Chart it, watch trends, alert a human — never
assert on it in Tier 1.

## What the generator doesn't reach

Codegen produces one case per **declared edge × data class with a budget**
— a single transition, `before → message → after`, built directly rather
than driven through a real sequence of user actions. That shape is
deliberate (it's what makes the case deterministic and cheap to generate),
and it's also exactly where its coverage ends. Four gaps worth naming, so
they get filled by hand rather than assumed to not exist:

**1. Sequences, not single edges.** A generated case proves one toggle
patches 21 nodes. It says nothing about whether the *tenth* toggle in a row
still patches 21 — a memoization bug, a growing closure, or state that
silently accumulates (e.g. an ever-growing `deleting` array if removal ever
stopped pruning it) would only show up over a run. Write these as ordinary
Scene tests that manually loop `update` N times and check node count /
patch size stay flat across the loop — the same `countVNodes` /
`countPatchMutations` primitives from `tests/perf/`, just composed by hand
instead of generated.

**2. Cross-machine interaction.** Budgets are declared per machine
(`todosData.budgets.ts`, `todoRow.budgets.ts`, `composer.budgets.ts`)
because edges belong to one machine's transition table. Real usage doesn't
respect that boundary — a user can submit a new todo while three others are
mid-delete. A generated suite will never produce that case because no
single edge represents it. This needs a hand-written scenario test that
drives multiple machines' messages through the same model in sequence.

**3. Virtualization's own correctness, once it exists.** Node count proves
the tree stays small. It says nothing about whether the *right* rows are in
that tree — scroll to row 60,000, is that the row rendered, or row 0 again?
Window recycling, scroll-position math, and overscan boundaries are
correctness properties of the virtualization implementation itself, not
things a budget on tree size can express. These need dedicated Scene tests
written after virtualization lands, probably property-style (scroll to N,
assert the visible row range).

**4. Wall-clock trends.** Per above, deliberately never gated — but "never
gated" isn't "never watched." Wiring `onSlow` into a metrics sink (see
`repos/foldkit/examples/slow-warnings/src/main.ts`'s `handleSlow` pattern)
and charting duration over commits is what actually catches "this got 3x
slower" before a user reports jank. No code for this exists yet in this
repo; it's a deploy-time/observability concern, not a test-suite one.

## The rule of thumb

Generated cases answer "does this one transition, in isolation, stay within
budget." Hand-written Scene tests answer "does the *system* — a sequence of
transitions, multiple machines, a real session — stay bounded." Both are
Tier 1 when they're counting; neither should ever assert on a millisecond.

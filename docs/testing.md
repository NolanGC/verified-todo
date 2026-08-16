# Foldkit Testing (Scene and Story)

Distilled from the vendored Foldkit docs (`repos/foldkit/packages/website/src/page/testing.md`, `testingStory.md`, `testingScene.md`). Keep this current with the source; it is a working summary, not a replacement for the full API.

## Why testing is easy

Foldkit is built on the Elm Architecture. `update` is pure: given a Model and a Message it always returns the same result. No DOM, no HTTP, no timers. Testing is therefore deterministic.

Two primitives, used together:

- **Story** tests the state machine: send Messages through `update`, resolve Commands inline, assert on the Model.
- **Scene** tests the rendered view: click buttons, type into inputs, press keys, assert on the VNode tree with accessible locators.

Both are pure, deterministic, and fast. Scene operates on the VNode tree directly. No DOM, no jsdom, no browser.

Use Story for update logic, edge cases, and Command wiring. Use Scene for user flows, view rendering, and accessibility.

## File naming

Name test files for the style, beside the code: `story.test.ts` drives `update`; `scene.test.ts` drives the rendered view. Prefix by subject when a folder holds several of one kind (`login.story.test.ts`). Colocate at any level, including inside a Submodel folder. A root-level `scene.test.ts` holds only flows that span pages.

## Imports

Import steps as named imports from the one module a file needs:

```ts
// Story only
import { Command, given, message, model, story } from "foldkit/story";
// Scene only
import { Command, click, expect, given, role, scene, type } from "foldkit/scene";
```

When one file mixes both, import the namespaces so the two `given`s stay distinguishable:

```ts
import { Scene, Story } from "foldkit";
```

The step that sets the initial Model is `given`, not `with` (`with` is a reserved word).

---

# Story

`Story` tests the state machine. The entire test is one `story` call.

## Story example

```ts
import { Command, given, message, model, story } from "foldkit/story";
import { expect, test } from "vitest";

test("delayed reset: count resets after the delay fires", () => {
  story(
    update,
    given({ count: 5 }),
    message(ClickedResetAfterDelay()),
    Command.expectExact(DelayReset),
    Command.resolve(DelayReset, CompletedDelayReset()),
    model((model) => {
      expect(model.count).toBe(0);
    }),
  );
});
```

Each step reads as a sentence: send a Message, resolve a Command, check the Model.

## Story API

| Step | Effect |
| --- | --- |
| `given(model)` | Sets the initial Model |
| `message(M)` | Feeds M through `update`; Commands stay pending |
| `model(fn)` | Asserts on the current Model |
| `Command.resolve(Def, Result)` | Resolves the first pending Command named by `Def`, feeding `Result` through `update` |
| `Command.resolveAll([Def, Result], ...)` | Resolves a batch in order; each entry resolves one matching dispatch. Cascading Commands resolve too. |
| `Command.resolveAllExact([Def, Result], ...)` | Resolves a batch and throws unless every listed resolver matches and nothing is left unresolved |
| `Command.expectExact(A, B)` | The pending Commands are exactly A and B (order-independent) |
| `Command.expectHas(A)` | A is among the pending Commands |
| `Command.expectNone()` | There are no pending Commands |
| `expectOutMessage(M)` / `expectNoOutMessage()` | Asserts on a Submodel three-tuple update's OutMessage |

`message` throws if a previous step left pending Commands. `story` throws at the end if any Command remains unresolved. Every Command `update` produces must be accounted for.

## Command matchers take a Definition or an instance

Pass a Definition to match by name only. Pass an instance like `FetchWeather({ zipCode: "90210" })` to match by name AND args. The instance form catches regressions where a Command fires with wrong inputs:

```ts
Command.expectExact(FetchWeather); // name only
Command.expectExact(FetchWeather({ zipCode: "90210" })); // name AND args
```

## Resolver queue semantics

`resolveAll` entries are a queue. Each entry resolves exactly one matching dispatch in declaration order. `[FetchCount, m1], [FetchCount, m2]` reads as two responses to two dispatches. For N identical responses compose with `Array.makeBy(n, () => [Def, message])`. Unused entries carry across calls; a new entry replaces any leftover resolver sharing its Definition or Instance shape (latest wins).

`resolveAllExact` is a claim about which Commands were dispatched: every listed entry must match within the call and no actual Command may remain unresolved. Supplied resolvers never carry forward.

## Testing side effects (separate from the state machine)

Story does not run Command Effects. To test that a Command's Effect parses a response correctly, test it separately with `Effect.provide` and a mock service layer. The simulation proves the state machine wires correctly; `Effect.provide` proves the side effect works.

---

# Scene

`Scene` tests features through the rendered view. The view runs on every step, so a crash or wrong render is caught.

## Scene example

```ts
import { Command, click, expect, given, inside, label, role, scene, text, type } from "foldkit/scene";
import { test } from "vitest";

test("type a zip code, click get weather, see the forecast", () => {
  scene(
    { update, view },
    given(model),
    type(label("Zip code"), "90210"),
    click(role("button", { name: "Get Weather" })),
    expect(role("button", { name: "Loading..." })).toExist(),
    Command.expectExact(FetchWeather({ zipCode: "90210" })),
    Command.resolve(FetchWeather, SucceededFetchWeather({ weather })),
    inside(
      role("article"),
      expect(text("Beverly Hills, California")).toExist(),
      expect(text("72\u00B0F")).toExist(),
    ),
  );
});
```

## Locators

Locators find elements the way users do. Each returns a single match; interactions and assertions accept a Locator or a CSS selector string.

| Locator | Finds |
| --- | --- |
| `role(role, options?)` | Elements by ARIA role; options narrow by name/state |
| `label(text)` | Form controls by aria-label or associated `<label>` |
| `placeholder(text)` | Inputs by placeholder |
| `text(text)` | Elements by visible text |
| `altText(text)` | Images by alt |
| `title(text)` | Elements by title |
| `testId(id)` | Elements by `data-testid` (escape hatch) |
| `displayValue(value)` | Form controls by current value |
| `selector(css)` | Elements by CSS selector |

### The role locator

`role(role, options?)` options: `name` (string or RegExp, matches accessible name), `level` (heading level), `checked` (`boolean | 'mixed'`), `selected`, `pressed`, `expanded`, `disabled` (all `boolean`, pressed also `'mixed'`).

```ts
role("button");
role("button", { name: "Save" });
role("option", { name: /PM/ });
role("heading", { level: 2 });
role("checkbox", { checked: true });
```

### Scoping

`within(parent, child)` scopes one locator. `inside(parent, ...steps)` scopes a block. Nested `inside` calls compose.

```ts
within(role("region", { name: "Sidebar" }), role("link"));
inside(
  role("dialog", { name: "Confirm" }),
  expect(role("heading")).toHaveText("Delete item?"),
  click(role("button", { name: "Cancel" })),
);
```

### Multi-match

`all.*` factories return a `LocatorAll` over every match. Pick with `first`, `last`, `nth(i)`, or narrow with `filter` (options: `has`, `hasNot`, `hasText`, `hasNotText`).

```ts
all.role("row");
first(all.role("row"));
last(all.role("button", { name: "Delete" }));
nth(all.role("row"), 2);
pipe(all.role("row"), filter({ hasText: "Alice" }), first);
```

## Interactions

Each interaction invokes the event handler, captures the dispatched Message, feeds it through `update`, and re-renders.

| Step | Invokes |
| --- | --- |
| `click`, `doubleClick`, `contextMenu`, `pointerDown`, `pointerUp` | The matching `On*` handler (bubbles to ancestors) |
| `hover` | `OnMouseEnter` (falls back to `OnMouseOver`) |
| `focus` / `blur` | `OnFocus` / `OnBlur` |
| `type(target, text)` | `OnInput` |
| `change(target, value)` | `OnChange` |
| `keydown(target, key, modifiers?)` | `OnKeyDown` (or `OnKeyDownPreventDefault`) |
| `submit(target)` | `OnSubmit` |

`tap(fn)` runs a function for side effects (ad-hoc assertions on raw VNodes or accumulated Commands) without breaking the step chain.

## Assertions

`expect(locator)` is an inline assertion; every matcher has a `.not` variant. Property/state/accessibility matchers require the Locator to match an element; use `toBeAbsent()` or `.not.toExist()` to assert absence.

| Matcher | Asserts the element... |
| --- | --- |
| `.toExist()` / `.toBeAbsent()` | Is / is not present |
| `.toBeVisible()` | Is not hidden |
| `.toBeEmpty()` | Has no text or children |
| `.toHaveText(v)` / `.toContainText(v)` | Text equals / includes v (string or regex) |
| `.toHaveAccessibleName(n)` / `.toHaveAccessibleDescription(d)` | Has the given accessible name / description |
| `.toBeDisabled()` / `.toBeEnabled()` | Disabled state |
| `.toBeChecked()` | aria-checked or checked |
| `.toHaveValue(v)` | Current form-control value |
| `.toHaveAttr(name, value)` | Attribute set |
| `.toHaveId(id)` / `.toHaveClass(name)` | Id / CSS class |
| `.toHaveStyle(name, value)` | Inline style property |

For `LocatorAll` use `expectAll(locatorAll).toHaveCount(n)` or `.toBeEmpty()`.

## Handled and ignored interactions

An interaction that falls through must be acknowledged. Scene fails when a handler produced no Message and no `expectIgnored()` followed, and it names the event and target. One acknowledgement covers one fall-through. An interaction on an element with no handler for that event throws, so a test cannot silently target the wrong element.

- `expectHandled()`: the preceding interaction's handler produced a Message.
- `expectIgnored()`: it produced `Option.none()` (fell through).

Only `expectIgnored()` distinguishes "correctly inert" from "no longer wired up". `expectHandled()` is also how to assert a key is consumed (`preventDefault()` runs for a handled `OnKeyDownPreventDefault`).

## Commands in Scene

Scene tracks Commands as pending until resolved, exactly like Story. Semantics:

- Pending Commands accumulate in dispatch order across steps.
- Resolving feeds the result Message through `update`; new Commands join the pending list.
- `Command.resolveAll` walks cascades within a batch; `Command.resolveAllExact` requires a full, exact match.
- Interactions throw if Commands are unresolved when they dispatch.
- `scene` throws at the end if any Command remains unresolved.

Prefer `Command.expectExact` as the default. Use `Command.expectHas` when only a subset matters. Same Definition-vs-instance rule as Story.

For a Command inside a child Submodel, resolve with the child's raw result Message; `resolve` replays the Command's own `mapMessages` wrapping automatically.

## Mounts in Scene

An `OnMount` attribute in the view is tracked as pending until acknowledged, mirroring Command resolution. UI components in `@foldkit/ui` declare mounts internally (popovers, modals), so rendering them surfaces pending mounts.

| Step | Effect |
| --- | --- |
| `Mount.resolve(Def, Result)` | Resolves the first pending mount by name |
| `Mount.resolveAll([Def, Result], ...)` | Resolves a batch in order |
| `Mount.expectExact(A, B)` / `Mount.expectHas(A)` / `Mount.expectNone()` | Pending-mount assertions |
| `Mount.expectEnded(Def)` | Acknowledges a mount that fired and then unmounted; required for every such mount, even if resolved, else the scene throws |

Pending mounts persist across re-renders (resolving does not re-pend). Same-named mounts disambiguate by occurrence. Interactions throw on unresolved mounts or unacknowledged unmounts; `scene` throws at the end.

## Subscriptions in Scene

A Message whose real cause is a Subscription (timer tick, WebSocket frame, global listener) has no element in the tree. `Subscription.emit(message)` feeds it through `update` and re-renders. Reach for it only when the cause lives outside the rendered tree; if a DOM affordance exists, click it instead (that proves handler wiring). `emit` throws on pending Commands/Mounts.

## Managed resources in Scene

A ManagedResource dispatches lifecycle Messages through its hooks. Steps declare outcomes like `Command.resolve` does, but leave nothing pending:

| Step | Effect |
| --- | --- |
| `ManagedResource.acquire(entry, ...args)` | Feeds `onAcquired(...args)`; Model must request the resource |
| `ManagedResource.failAcquire(entry, error)` | Feeds `onAcquireError(error)`; Model must request the resource |
| `ManagedResource.release(entry)` | Feeds `onReleased()`; Model must no longer request it |

Each step gates against the Model's requirements first and throws if the Model contradicts the declared lifecycle outcome.

## Custom elements in Scene

`CustomElement.emit(spec, target, eventName, detail)` dispatches a declared CustomEvent on a rendered element; the Message comes from the same mapping the browser event runs. The element must be in the tree with the event's attribute attached.

## OutMessages in Scene

For a Submodel three-tuple update, `expectOutMessage(expected)` asserts the OutMessage is `Some(expected)`; `expectNoOutMessage()` asserts none. Keep every branch of an OutMessage-returning update on the three-tuple shape.

## Submodels with ViewInputs

A Submodel with `ViewInputs` has a `(model, viewInputs, h)` view. `withViewInputs(view, defaults)` closes the gap: pass the view and full defaults once, then vary value inputs per test. `packages/ui/src/slider/scene.test.ts` is the canonical example.

---

# Story vs Scene

Complementary. Story tests the state machine: does this Message sequence produce the right Model? Scene tests the contract: does this feature work from the user's perspective?

- **Story**: update logic, edge cases, Command wiring.
- **Scene**: user flows, view rendering, accessibility.

A well-tested app uses both. In this repo, `frontend/src/story.test.ts` and `frontend/src/scene.test.ts` follow this split.

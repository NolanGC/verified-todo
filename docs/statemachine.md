# Foldkit Experimental State Machine

Distilled from the vendored Foldkit source. The module is experimental and its
shape will move; the code is at `repos/foldkit/packages/foldkit/src/experimental/machine/machine.ts`, a worked example is at `repos/foldkit/examples/state-machine/src/main.ts`, and the behavior tests are in `machine.test.ts`.

## What it is

A declarative transition table compiled into a pure transition function. Control state goes through a Machine; extended state (plain data living inside a state) does not. The Machine is not a runtime: `transition` has the same shape as a Foldkit `update` branch and returns `[nextState, commands]`, so the machine state lives in the Model and Foldkit never learns the Machine exists.

Because every Edge names a literal target tag, the Edge set is plain data that a generator can read directly: reachable states, unreachable states, dead transitions, and a Mermaid diagram all come from it.

## Core types

- **State**: a discriminated union tagged by `_tag` (built with `ts(...)`).
- **Message**: the triggering tagged union (built with `m(...)`).
- **Edge**: one transition, declared with `to(target, build, commands?)`.
- **Guarded edge**: `when(guard, target, build, commands?)` fires only if the guard passes; `otherwise(to(...))` is the unconditional fallback at the end of a guard list.
- **TransitionTable**: `{ [sourceTag]: { on: { [messageTag]: Edge | GuardedEdge[] } } }`. A source state or Message absent from the table is ignored.

## define (two stages)

```ts
import { Machine } from "foldkit/experimental";
import { otherwise, to, when } from "foldkit/experimental/machine";

const checkoutMachine = Machine.define({ state: CheckoutState, message: Message })({
  initial: Cart({ isShippingRequired: true }),
  states: {
    Cart: {
      on: {
        ClickedContinue: [
          when(
            state => state.isShippingRequired,
            "Shipping",
            ({ state }) => Shipping({ isShippingRequired: state.isShippingRequired }),
          ),
          otherwise(
            to("Payment", ({ state }) =>
              Payment({
                isPaymentMethodSelected: false,
                isShippingRequired: state.isShippingRequired,
              }),
            ),
          ),
        ],
      },
    },
    // ...more states
  },
});
```

The split into two calls is what lets TypeScript narrow `state` and `message` inside every Edge from its table position; a single-call form would check the table while the type parameters are still being inferred and the narrowing collapses.

## to, when, otherwise

`to(target, build, commands?)` declares an unconditional Edge. `build` receives an `EdgeInput` (`{ state, message, guardValue }`) narrowed to the variants the Edge sits under, and must return the target variant. The optional `commands` callback returns transition-time effects as ordinary Commands.

```ts
SelectedEdition: to("Cart", ({ state, message }) =>
  evo(state, { isShippingRequired: () => message.isShippingRequired }),
),
```

`when(guard, target, build, commands?)` guards an Edge. Guard lists run in order; the first guard that passes fires its Edge. A guard returns either:

- an `Option`: `Some` passes, and the wrapped value flows into `build` and `commands` as `guardValue`; `None` skips to the next guard.
- a plain `boolean`: `true` passes and `guardValue` is `void`.

```ts
// Option guard: the value is carried into the Edge as guardValue.
SubmittedPromoCode: [
  when(
    reviewToMaybeDiscount, // (review) => Option<Discount>
    "Review",
    ({ state, guardValue: discount }) =>
      evo(state, { promo: () => AppliedPromo({ discount }) }),
  ),
  otherwise(
    to("Review", ({ state }) => evo(state, { promo: () => RejectedPromo() })),
  ),
],
```

```ts
// boolean guard with an otherwise fallback (exponential backoff retry).
SocketErrored: [
  when(
    state => state.attemptCount < MAX_CONNECT_ATTEMPTS,
    "Reconnecting",
    ({ state }) =>
      Reconnecting({
        attemptCount: state.attemptCount,
        delayMillis: backoffDelayMillis(state.attemptCount),
      }),
  ),
  otherwise(
    to("Failed", ({ state, message }) =>
      Failed({ attemptCount: state.attemptCount, reason: message.reason }),
    ),
  ),
],
```

`otherwise(edge)` is the unconditional fallback that terminates a guard list. Guards after an `otherwise` are dead transitions (reported by `deadTransitions`).

## The Machine object

`define(...)` returns a compiled Machine:

| Member | Returns |
| --- | --- |
| `initial` | The initial state |
| `stateTags` | All state tags, from the state union Schema |
| `edges` | Every Edge as plain data (`from`, `messageTag`, `target`, `guard`) |
| `transition(state, message)` | `[nextState, commands]`. Matches no Edge, returns `[state, []]`. Same shape as an `update` branch. |
| `step(state, message)` | A `TransitionResult`: `{ _tag: "Transitioned", from, target, messageTag, state, commands }` or `{ _tag: "Ignored", stateTag, messageTag, state }` |
| `reachableFrom(tag)` | The set of states reachable from `tag` |
| `unreachableStates()` | States not reachable from `initial` |
| `deadTransitions()` | Edges that can never fire, each with a reason (`UnreachableSource` or `ShadowedByOtherwise`) |
| `toMermaid()` | A `stateDiagram-v2` Mermaid diagram of the table |

`transition` and `step` are the runtime entry points; the rest feed static analysis and codegen.

## Wiring the Machine into a Foldkit app

The machine state lives in the Model. A `stepMachine` helper runs `step` and folds the result into the Model, its transition-time Commands, and (optionally) a transition log:

```ts
const stepMachine =
  (message: Message) =>
  (model: Model): UpdateReturn => {
    const result = checkoutMachine.step(model.checkout, message);

    const { state: nextCheckout } = result;

    const transitionCommands = M.value(result).pipe(
      M.tagsExhaustive({
        Transitioned: ({ commands }) => commands,
        Ignored: () => [],
      }),
    );

    return [
      evo(model, { checkout: () => nextCheckout }),
      transitionCommands,
    ];
  };
```

`update` routes the app's Messages into the Machine, then falls through to the plain update for Messages the Machine does not own:

```ts
export const update = (model: Model, message: Message): UpdateReturn =>
  M.value(message).pipe(
    M.withReturnType<UpdateReturn>(),
    M.tag("GotEditionRadioGroupMessage", ({ message }) =>
      foldEditionRadioGroup(model, message),
    ),
    M.orElse(() => stepMachine(message)(model)),
  );
```

An edge Command that needs a service threads its requirements into the Machine's `R`. When every edge Command shares one service, `R` is inferred; when edges need distinct services, supply the union on the second call: `Machine.define({ state, message })<A | B>({ ... })`.

## Static analysis and codegen

The Edge set is enumerable data, which is the point of the module for a verification harness. `unreachableStates()` and `deadTransitions()` surface transitions that can never fire, and `toMermaid()` renders the table for review. A generator reads `edges` to emit one test stub per declared Edge, one no-op assertion per illegal state x Message cell, and two stubs per guarded Edge (Some / None), so the happy branch cannot be covered alone by accident. The transition table is the single source of truth: there is no drift between the declared edges and what the codegen walks.

## Rules that keep the table honest

- No hand-written `update` in a machine module; the table is the implementation.
- `build` must not branch on `state._tag`. A conditional on control state inside `build` is an undeclared transition.
- `to`'s target must be a state literal, never computed. A computed target is invisible to the generator and silently breaks coverage.
- Validation is reachability, not branching: an empty-title submit is a `when` guard returning `Option.none()` (the edge is not live), not an `if` inside a handler. A guard is visible to the generator; an `if` is not.

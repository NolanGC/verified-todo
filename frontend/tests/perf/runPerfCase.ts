// Shared execution for a generated perf case: drive `before` through
// `update`, render both sides, and check the declared budget. Imported by
// every generated tests/generated/<name>.perf.gen.test.ts file.
import { Context, Effect } from "effect";
import { MountTracker } from "foldkit/mount";

import { update, view, type Message } from "../../src/main";
import { countPatchMutations } from "./patchCounter";
import type { PerfCase } from "./types";
import { countVNodes } from "./vnodeCount";

// Not part of foldkit's public exports (no "./html"/"./runtime" subpath
// carrying these) — frontend/scripts/render-app.ts already reaches
// __htmlBuilder the same way.
import {
  __clearRuntime,
  __htmlBuilder,
  __setRuntime,
} from "../../node_modules/foldkit/dist/html/index.js";
import { Dispatch } from "../../node_modules/foldkit/dist/runtime/runtime.js";

const h = __htmlBuilder<Message>();

// `view()` normally only ever runs inside a runtime-pushed frame (Runtime's
// render loop, or Scene's own renderView) — `h.submodel` (used by the
// virtualized todo list) reads that frame to register its child boundary,
// and throws "getCurrentFrame called without an active runtime frame" if
// none is active. This harness calls `view()` directly, outside either of
// those, so it has to push a minimal standalone frame itself. No real
// dispatch is needed since nothing here fires an event.
const noOpDispatch = {
  dispatchAsync: () => Effect.void,
  dispatchSync: () => {},
};
const runtimeContext = Context.make(Dispatch, noOpDispatch).pipe(
  Context.add(MountTracker, { started: () => {}, ended: () => {} }),
);

const renderStandalone = (model: Parameters<typeof view>[0]): unknown => {
  __setRuntime(noOpDispatch.dispatchSync, runtimeContext);
  try {
    return view(model, h);
  } finally {
    __clearRuntime();
  }
};

const bodyOf = (rendered: unknown): unknown =>
  typeof rendered === "object" && rendered !== null && "body" in rendered
    ? (rendered as { body: unknown }).body
    : rendered;

export const runPerfCase = (kase: PerfCase): void => {
  const before = kase.before();
  const [after] = update(before, kase.message(before));

  if (kase.budget.kind === "nodeCount") {
    const count = countVNodes(bodyOf(renderStandalone(after)) as never);
    if (count > kase.budget.max) {
      throw new Error(
        `node count ${count} exceeds budget ${kase.budget.max} (data class: ${kase.budget.dataClass})`,
      );
    }
    return;
  }

  const mutations = countPatchMutations(
    bodyOf(renderStandalone(before)),
    bodyOf(renderStandalone(after)),
  );
  if (mutations > kase.budget.max) {
    throw new Error(
      `patch mutations ${mutations} exceed budget ${kase.budget.max} (data class: ${kase.budget.dataClass})`,
    );
  }
  // The floor is the responsiveness half of the budget: this edge is one a
  // user triggers, so the render it produces has to differ from the render
  // before it. Zero mutations means the click landed and the screen did not
  // move — the user waits on the network to find out anything happened.
  if (kase.budget.min !== undefined && mutations < kase.budget.min) {
    throw new Error(
      `patch mutations ${mutations} below responsiveness floor ${kase.budget.min} ` +
        `(data class: ${kase.budget.dataClass}) — this edge is user-initiated, so it must ` +
        `produce visible feedback in the same tick, without waiting for a command to resolve`,
    );
  }
};

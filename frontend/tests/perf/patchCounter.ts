// Counts real DOM mutations performed by a single patch() call, by
// instrumenting the DOM methods foldkit's differ writes through — see
// repos/foldkit/packages/foldkit/src/snabbdom/htmldomapi.ts, the exact seam
// every structural/attribute/text mutation funnels through. Foldkit exposes
// patch *duration* (via `slow`), not magnitude; this wrapper is what gives
// us the count instead. There is no upstream instrumentation for this —
// confirmed by grepping foldkit's own vdom/snabbdom source and test suite.
//
// `patch` isn't part of foldkit's public package exports (no "./vdom"
// subpath); frontend/scripts/render-app.ts already reaches it the same way,
// by relative path straight into the compiled dist.
import { patch } from "../../node_modules/foldkit/dist/vdom.js";

type PatchFn = (oldVnode: unknown, vnode: unknown) => unknown;
const patchFn = patch as PatchFn;

const countMutationsDuring = (run: () => void): number => {
  let count = 0;
  const bump = <F extends (...args: never[]) => unknown>(fn: F): F =>
    function (this: unknown, ...args: never[]) {
      count++;
      return fn.apply(this, args);
    } as F;

  const nodeProto = Node.prototype;
  const elementProto = Element.prototype;
  // DOMTokenList isn't a registered global under happy-dom; get its
  // prototype off a throwaway element's classList instead.
  const tokenListProto: DOMTokenList = Object.getPrototypeOf(
    document.createElement("div").classList,
  );
  const textContentDescriptor = Object.getOwnPropertyDescriptor(
    Node.prototype,
    "textContent",
  );
  if (textContentDescriptor?.set === undefined) {
    throw new Error("expected Node.prototype.textContent to have a setter");
  }

  const original = {
    appendChild: nodeProto.appendChild,
    removeChild: nodeProto.removeChild,
    insertBefore: nodeProto.insertBefore,
    setAttribute: elementProto.setAttribute,
    removeAttribute: elementProto.removeAttribute,
    toggleAttribute: elementProto.toggleAttribute,
    classListAdd: tokenListProto.add,
    classListRemove: tokenListProto.remove,
    classListToggle: tokenListProto.toggle,
    textContentSet: textContentDescriptor.set,
  };

  Object.assign(nodeProto, {
    appendChild: bump(original.appendChild),
    removeChild: bump(original.removeChild),
    insertBefore: bump(original.insertBefore),
  });
  Object.assign(elementProto, {
    setAttribute: bump(original.setAttribute),
    removeAttribute: bump(original.removeAttribute),
    toggleAttribute: bump(original.toggleAttribute),
  });
  Object.assign(tokenListProto, {
    add: bump(original.classListAdd),
    remove: bump(original.classListRemove),
    toggle: bump(original.classListToggle),
  });
  Object.defineProperty(Node.prototype, "textContent", {
    ...textContentDescriptor,
    set(this: Node, value: string | null) {
      count++;
      original.textContentSet?.call(this, value);
    },
  });

  try {
    run();
  } finally {
    Object.assign(nodeProto, {
      appendChild: original.appendChild,
      removeChild: original.removeChild,
      insertBefore: original.insertBefore,
    });
    Object.assign(elementProto, {
      setAttribute: original.setAttribute,
      removeAttribute: original.removeAttribute,
      toggleAttribute: original.toggleAttribute,
    });
    Object.assign(tokenListProto, {
      add: original.classListAdd,
      remove: original.classListRemove,
      toggle: original.classListToggle,
    });
    Object.defineProperty(Node.prototype, "textContent", textContentDescriptor);
  }

  return count;
};

/**
 * Mounts `beforeVNode` to a detached container, patches to `afterVNode`, and
 * returns the number of DOM mutations the SECOND patch performed. The
 * initial mount is deliberately not counted — only the transition is.
 */
export const countPatchMutations = (
  beforeVNode: unknown,
  afterVNode: unknown,
): number => {
  const container = document.createElement("div");
  const mounted = patchFn(container, beforeVNode);
  return countMutationsDuring(() => {
    patchFn(mounted, afterVNode);
  });
};

// Counts VNodes in a rendered tree. Used for node-count budgets, taken from
// Scene's `html` (a VNode tree, no real DOM) — see docs/generated-performance-tests.md.
//
// A foldkit VNode's `children` array mixes VNode elements and raw text
// strings; a bare string child counts as one node, same as an element.
interface VNodeLike {
  readonly children?: ReadonlyArray<VNodeLike | string> | undefined;
}

export const countVNodes = (
  node: VNodeLike | string | null | undefined,
): number => {
  if (node === null || node === undefined) return 0;
  if (typeof node === "string") return 1;
  const children = node.children ?? [];
  return (
    1 + children.reduce((sum: number, child) => sum + countVNodes(child), 0)
  );
};

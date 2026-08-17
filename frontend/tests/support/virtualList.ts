// VirtualList.init() starts in `Unmeasured` state; view() renders zero rows
// until a real `ResizeObserver` fires and measures the container (see
// @foldkit/ui/virtualList's visibleWindow: `Option.none()` on Unmeasured ->
// an empty container). The real app measures for real, once mounted with a
// live subscription. Every synchronous test/fixture harness here — Scene
// tests, design pixel fixtures, story fills, perf cases — takes a single
// snapshot with no live ResizeObserver, so none of them would ever see a
// rendered row without this: construct the model already `Measured`.
import * as VirtualList from "@foldkit/ui/virtualList";

import { TODO_ROW_HEIGHT_PX } from "../../src/main";

export const measuredTodoList = (
  id: string,
  containerHeight = 600,
): VirtualList.Model => ({
  ...VirtualList.init({ id, rowHeightPx: TODO_ROW_HEIGHT_PX }),
  measurement: { _tag: "Measured", containerHeight },
});

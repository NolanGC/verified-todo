import type { MachineEntry } from "./adapter";
import { composerMachine } from "./composer";
import { todosDataMachine } from "./todosData";
import { todoRowMachine } from "./todoRow";

export const MACHINES: ReadonlyArray<MachineEntry> = [
  { name: "composer", title: "Composer", machine: composerMachine },
  { name: "todosData", title: "TodosData", machine: todosDataMachine },
  { name: "todoRow", title: "TodoRow", machine: todoRowMachine },
];

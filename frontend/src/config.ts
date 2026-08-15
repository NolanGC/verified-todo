// Always injected by Alchemy (see alchemy.run.ts); absence is a wiring bug.
const url = import.meta.env.VITE_API_URL;
if (url === undefined) {
  throw new Error("VITE_API_URL is not set.");
}
export const API_URL: string = url;

import { fileURLToPath } from "node:url";

// Shared by the Vite build, Vitest, and the Bun prerender pass. `rootDir`
// feeds StyleX's class-name hashes, so all three must pass the same value.
export const stylexOptions = {
  unstable_moduleResolution: {
    type: "commonJS" as const,
    rootDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  // Layers would lose to the unlayered reset in `src/styles.css`.
  useCSSLayers: false,
};

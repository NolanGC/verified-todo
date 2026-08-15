import stylex from "@stylexjs/unplugin";
import { defineConfig } from "vitest/config";

import { stylexOptions } from "./scripts/stylex-options";

export default defineConfig({
  // Vitest does not inherit `vite.config.ts` plugins, so StyleX is registered
  // again here. Rollup adapter, not Vite: the Vite one leaves an HMR poller
  // running that hangs the test process on exit.
  plugins: [stylex.rollup(stylexOptions)],
  test: {
    environment: "happy-dom",
    setupFiles: ["./src/vitest-setup.ts"],
    env: {
      VITE_API_URL: "http://localhost:8788",
    },
    server: {
      deps: {
        inline: ["foldkit", "@foldkit/ui", "@foldkit/devtools"],
      },
    },
  },
});

import { transformSync } from "@babel/core";
import stylexBabelPlugin from "@stylexjs/babel-plugin";
import { plugin } from "bun";
import { fileURLToPath } from "node:url";

import { stylexOptions } from "./stylex-options";

// Prerendering loads `src/main.ts` through Bun rather than Vite, where
// `stylex.create` would throw uncompiled. Importing this registers the same
// compiler as a Bun loader. The collected CSS is discarded — only the class
// names matter, since the stylesheet comes from the Vite build.
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const SOURCE = new RegExp(
  `^${SRC.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*\\.tsx?$`,
);

plugin({
  name: "stylex",
  setup(build) {
    build.onLoad({ filter: SOURCE }, async ({ path }) => {
      const source = await Bun.file(path).text();

      // Only modules importing the library can contain StyleX calls.
      if (!source.includes("@stylexjs/stylex")) {
        return { contents: source, loader: "ts" };
      }

      const result = transformSync(source, {
        babelrc: false,
        configFile: false,
        filename: path,
        // Parse TS but leave it; Bun strips it via the `ts` loader.
        parserOpts: { plugins: ["typescript"] },
        plugins: [[stylexBabelPlugin, stylexOptions]],
      });

      return { contents: result?.code ?? source, loader: "ts" };
    });
  },
});

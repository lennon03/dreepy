import type { BunPlugin } from "bun";
import { compile, compileModule } from "svelte/compiler";

const tsTranspiler = new Bun.Transpiler({ loader: "ts" });

/** Bun bundler plugin for Svelte 5: .svelte components and .svelte.ts / .svelte.js rune modules. */
export function sveltePlugin(dev = false): BunPlugin {
  return {
    name: "svelte",
    setup(build) {
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
        const source = await Bun.file(path).text();
        const result = compile(source, {
          filename: path,
          generate: "client",
          css: "injected",
          dev,
        });
        return { contents: result.js.code, loader: "js" };
      });
      build.onLoad({ filter: /\.svelte\.(ts|js)$/ }, async ({ path }) => {
        let source = await Bun.file(path).text();
        if (path.endsWith(".ts")) source = tsTranspiler.transformSync(source);
        const result = compileModule(source, { filename: path, generate: "client", dev });
        return { contents: result.js.code, loader: "js" };
      });
    },
  };
}

// Builds ekadashi.bundle.js (the self-contained page used by the Claude
// artifact and GitHub Pages) from the same components the Next app uses.
// The differences: components/ekadashi-ai.js (server proxy) is swapped for
// ekadashi-ai.sample.js (asks Claude in the artifact, no key), and
// components/ekadashi-cloud.js (hosted services) for a stub that turns them off.
//
//   node build-artifact/build.mjs
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const swapAI = {
  name: "swap-ai",
  setup(b) {
    b.onResolve({ filter: /\/ekadashi-ai(\.js)?$/ }, () => ({ path: path.join(here, "ekadashi-ai.sample.js") }));
    // no server inside Claude: automatic clips, AI voices and YouTube upload stay off
    b.onResolve({ filter: /\/ekadashi-cloud(\.js)?$/ }, () => ({ path: path.join(here, "ekadashi-cloud.artifact.js") }));
  },
};

await build({
  entryPoints: [path.join(here, "entry.jsx")],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020"],
  jsx: "automatic",
  loader: { ".js": "jsx" },
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: path.join(root, "ekadashi.bundle.js"),
  // ../components import react; resolve it from this folder's own install
  nodePaths: [path.join(here, "node_modules")],
  plugins: [swapAI],
  logLevel: "warning",
});
console.log("built ekadashi.bundle.js");

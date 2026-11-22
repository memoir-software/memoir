import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/app.js"],
  bundle: true,
  outfile: "dist/app.js",
  minify: true,
  format: "esm",
  target: ["es2022"],
});
await Promise.all(
  ["index.html", "style.css", "editorial.css"].map((file) =>
    copyFile(`src/${file}`, `dist/${file}`),
  ),
);

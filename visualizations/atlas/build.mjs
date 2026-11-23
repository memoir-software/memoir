import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { applyViewerBrand } from "../brand.mjs";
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
  ["style.css", "editorial.css"].map((file) =>
    copyFile(`src/${file}`, `dist/${file}`),
  ),
);
const template = await readFile("src/index.html", "utf8");
await writeFile("dist/index.html", await applyViewerBrand(template, "Atlas"));

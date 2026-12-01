import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyViewerBrand } from "../common/brand.mjs";
const here = dirname(fileURLToPath(import.meta.url));

export async function buildAtlas(output = join(here, "dist")) {
  await mkdir(output, { recursive: true });
  await build({
    absWorkingDir: here,
    entryPoints: ["src/app.js"],
    bundle: true,
    outfile: join(output, "app.js"),
    minify: true,
    format: "esm",
    target: ["es2022"],
  });
  await Promise.all(["style.css", "editorial.css"].map(file =>
    copyFile(join(here, "src", file), join(output, file))));
  const template = await readFile(join(here, "src/index.html"), "utf8");
  await writeFile(join(output, "index.html"), await applyViewerBrand(template, "Atlas"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await buildAtlas();

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const { version } = JSON.parse(
  await readFile(join(root, "extension/manifest.json"), "utf8"),
);
const packageJson = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);
if (packageJson.version !== version) {
  throw new Error(
    "Versi package.json dan manifest.json harus sama sebelum build.",
  );
}
try {
  execFileSync("python3", ["--version"], { stdio: "pipe" });
} catch (error) {
  throw new Error(
    "Python 3 diperlukan untuk membuat ZIP. Pastikan python3 tersedia di PATH.",
    { cause: error },
  );
}
for (const path of ["docs/usage.md", "PRIVACY.md"]) {
  await readFile(join(root, path));
}
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
for (const browser of ["chrome-brave", "firefox"]) {
  const target = join(dist, browser);
  await cp(join(root, "extension"), target, { recursive: true });
  if (browser === "firefox") {
    const manifest = JSON.parse(
      await readFile(join(target, "manifest.json"), "utf8"),
    );
    manifest.browser_specific_settings = {
      gecko: {
        id: "anggota-group-exporter@local.extension",
        strict_min_version: "142.0",
        data_collection_permissions: { required: ["none"] },
      },
    };
    await writeFile(
      join(target, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
    );
  }
  await cp(join(root, "docs/usage.md"), join(target, "PANDUAN.md"));
  await cp(join(root, "PRIVACY.md"), join(target, "PRIVACY.md"));
  execFileSync(
    "python3",
    [
      "-m",
      "zipfile",
      "-c",
      join(dist, `anggota-${browser}.zip`),
      ...[
        "manifest.json",
        "popup",
        "lib",
        "content.js",
        "icons",
        "PANDUAN.md",
        "PRIVACY.md",
      ],
    ],
    { cwd: target },
  );
  await cp(
    join(dist, `anggota-${browser}.zip`),
    join(dist, `anggota-v${version}-${browser}.zip`),
  );
  console.log(
    `Dibuat: dist/${browser}/ dan dist/anggota-v${version}-${browser}.zip`,
  );
}

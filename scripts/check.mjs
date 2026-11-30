import assert from "node:assert/strict";
import { readFile, readdir, access } from "node:fs/promises";
import { dirname, resolve, join, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "extension");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const sourceManifest = await readJson(join(source, "manifest.json"));
const packageJson = await readJson(join(root, "package.json"));
const lock = await readJson(join(root, "package-lock.json"));
const version = sourceManifest.version;

async function filesIn(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(prefix, entry.name);
    if (entry.isDirectory())
      files.push(...(await filesIn(join(directory, entry.name), path)));
    else if (entry.isFile()) files.push(path);
    else throw new Error(`Berkas selain file biasa tidak didukung: ${path}`);
  }
  return files.sort();
}

async function checkLocalPath(directory, path) {
  assert.equal(typeof path, "string", "Path paket harus berupa string");
  const resolved = resolve(directory, path);
  const local = relative(directory, resolved);
  assert.ok(
    local && !local.startsWith("..") && !isAbsolute(local),
    `Path di luar paket: ${path}`,
  );
  await access(resolved);
}

assert.equal(
  packageJson.version,
  version,
  "Versi package dan manifest berbeda",
);
assert.equal(lock.version, version, "Versi lockfile dan manifest berbeda");
assert.equal(lock.packages[""].version, version, "Versi root lockfile berbeda");
assert.equal(packageJson.name, lock.name, "Nama package dan lockfile berbeda");

for (const [path, pattern] of [
  ["content.js", /extensionVersion:\s*"([^"]+)"/],
  ["lib/participants.js", /version:\s*"([^"]+)"/],
  ["popup/popup.html", /class="local-badge">v([^<]+)</],
]) {
  const text = await readFile(join(source, path), "utf8");
  assert.equal(text.match(pattern)?.[1], version, `Versi ${path} berbeda`);
}

const sourceFiles = await filesIn(source);
for (const directory of [source, join(root, "scripts")]) {
  for (const path of await filesIn(directory)) {
    if (/\.(?:js|mjs)$/.test(path))
      execFileSync(process.execPath, ["--check", join(directory, path)]);
  }
}

const popupScript = await readFile(join(source, "popup/popup.js"), "utf8");
const injected = popupScript.match(/files:\s*\[([\s\S]*?)\]/)?.[1];
assert.ok(injected, "Daftar script injeksi tidak ditemukan");
for (const [, path] of injected.matchAll(/"([^"]+)"/g))
  await checkLocalPath(source, path);

const expectedFiles = [...sourceFiles, "PANDUAN.md", "PRIVACY.md"].sort();
for (const browser of ["chrome-brave", "firefox"]) {
  const directory = join(root, "dist", browser);
  const manifest = await readJson(join(directory, "manifest.json"));
  const expectedManifest = structuredClone(sourceManifest);
  if (browser === "firefox") {
    expectedManifest.browser_specific_settings = {
      gecko: {
        id: "anggota-group-exporter@local.extension",
        strict_min_version: "142.0",
        data_collection_permissions: { required: ["none"] },
      },
    };
  }
  assert.deepEqual(
    manifest,
    expectedManifest,
    `Manifest build ${browser} tidak sesuai sumber`,
  );
  assert.equal(manifest.manifest_version, 3, "Manifest harus v3");
  assert.deepEqual(
    manifest.permissions,
    ["activeTab", "scripting"],
    "Izin ekstensi berubah",
  );
  for (const field of [
    "host_permissions",
    "optional_host_permissions",
    "optional_permissions",
    "content_scripts",
  ]) {
    assert.ok(
      !manifest[field]?.length,
      `Akses tambahan tidak diperlukan: ${field}`,
    );
  }
  await checkLocalPath(directory, manifest.action.default_popup);
  for (const path of [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ]) {
    await checkLocalPath(directory, path);
  }
  assert.deepEqual(
    await filesIn(directory),
    expectedFiles,
    `Isi paket ${browser} tidak lengkap atau berlebih`,
  );
  for (const path of expectedFiles.filter((path) => path !== "manifest.json")) {
    const original =
      path === "PANDUAN.md"
        ? join(root, "docs/usage.md")
        : path === "PRIVACY.md"
          ? join(root, "PRIVACY.md")
          : join(source, path);
    assert.deepEqual(
      await readFile(join(directory, path)),
      await readFile(original),
      `Berkas build kedaluwarsa: ${browser}/${path}`,
    );
  }
  const archive = join(root, "dist", `anggota-${browser}.zip`);
  execFileSync("python3", [
    "-c",
    `
import pathlib, sys, zipfile
directory = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as archive:
    if archive.testzip() is not None:
        raise ValueError("ZIP rusak")
    names = [item.filename for item in archive.infolist() if not item.is_dir()]
    expected = sorted(path.relative_to(directory).as_posix() for path in directory.rglob("*") if path.is_file())
    if sorted(names) != expected:
        raise ValueError("Isi ZIP tidak sesuai folder build")
    for name in names:
        if archive.read(name) != (directory / name).read_bytes():
            raise ValueError("Isi ZIP berbeda: " + name)
`,
    archive,
    directory,
  ]);
  assert.deepEqual(
    await readFile(archive),
    await readFile(join(root, "dist", `anggota-v${version}-${browser}.zip`)),
    "ZIP versi berbeda dari paket utama",
  );
}
console.log(
  `Valid: versi ${version}, sintaks, script injeksi, manifest, isi paket, dan kedua ZIP browser.`,
);

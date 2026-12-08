// Rebuild the checked-in app and browser icons: node apps/desktop/scripts/build-icons.mjs
// Requires npm ci, but no extra graphics software or packages.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
const root = fileURLToPath(new URL("../", import.meta.url));
const icons = join(root, "src-tauri", "icons");
const web = join(root, "public");
const temporary = mkdtempSync(join(tmpdir(), "flownote-icons-"));
const sizes = [16, 24, 32, 48, 64, 128, 256];

function render(source, requested) {
  execFileSync(process.execPath, [cli, "icon", source, "-o", temporary,
    ...requested.flatMap(size => ["-p", String(size)])], { stdio: "inherit" });
}
function png(size) {
  return join(temporary, `${size}x${size}.png`);
}
// Each ICO directory entry points to its own native PNG, including the optically
// tuned 16 px drawing. Do not create it by resampling a single raster master.
function writeIco(destination, requested) {
  const directory = Buffer.alloc(6 + 16 * requested.length);
  directory.writeUInt16LE(1, 2); // type: image icon
  directory.writeUInt16LE(requested.length, 4);
  let offset = directory.length;
  const images = requested.map((size, index) => {
    const image = readFileSync(png(size));
    const entry = 6 + 16 * index;
    directory[entry] = directory[entry + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, entry + 4);  // RGB planes
    directory.writeUInt16LE(32, entry + 6); // RGBA
    directory.writeUInt32LE(image.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += image.length;
    return image;
  });
  writeFileSync(destination, Buffer.concat([directory, ...images]));
}

try {
  render(join(web, "flownote.svg"), [...sizes.slice(1), 512]);
  render(join(icons, "flownote-micro.svg"), [16]);
  for (const [size, name] of [[32, "32x32"], [128, "128x128"], [256, "128x128@2x"], [512, "icon"]]) {
    copyFileSync(png(size), join(icons, `${name}.png`));
  }
  writeIco(join(icons, "icon.ico"), sizes);
  writeIco(join(web, "favicon.ico"), [16, 24, 32, 48]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}

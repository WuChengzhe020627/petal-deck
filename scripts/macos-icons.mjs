import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Keep the shared artwork and every non-Mac bundle asset untouched.
const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "petaldeck-icons-"));
const icon = (source, ...options) => execFileSync(process.execPath,
  [join(root, "node_modules/@tauri-apps/cli/tauri.js"), "icon", source, "-o", temp, ...options],
  { cwd: root, stdio: "inherit" });

try {
  const svg = readFileSync(join(root, "assets/petaldeck-logo.svg"), "utf8");
  const viewBox = 'viewBox="0 0 1024 1024"';
  if (!svg.includes(viewBox) || !svg.includes('width="896" height="896"')) {
    throw new Error("Recheck the Dock margins against the new logo geometry");
  }
  // Give the opaque tile 100 px of clearance per side in the 1024 px master.
  const side = 1024 * 896 / 824;
  const start = (1024 - side) / 2;
  const dock = join(temp, "dock.svg");
  writeFileSync(dock, svg.replace(viewBox, `viewBox="${start} ${start} ${side} ${side}"`));
  icon(dock);
  icon("assets/petaldeck-menubar.svg", "-p", "44");
  copyFileSync(join(temp, "icon.icns"), join(root, "src-tauri/icons/icon.icns"));
  copyFileSync(join(temp, "44x44.png"), join(root, "src-tauri/icons/menubar.png"));
} finally {
  rmSync(temp, { recursive: true, force: true });
}

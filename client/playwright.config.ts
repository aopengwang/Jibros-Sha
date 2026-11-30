import { defineConfig } from "@playwright/test";

// Browser tests against the real Python server serving the built client (npm run e2e
// builds first). Uses your installed Chrome, so no browser download is needed.
const PORT = 8766;
const python =
  process.env.SGS_PYTHON ?? (process.platform === "win32" ? ".venv\\Scripts\\python.exe" : ".venv/bin/python");

export default defineConfig({
  testDir: "./e2e",
  timeout: 300_000, // (whole games, at the table's slow animation speed)
  fullyParallel: true,
  reporter: [["list"]],
  expect: {
    // A fixed small budget, not a ratio: 1% of a full page is enough to hide a changed icon.
    toHaveScreenshot: { maxDiffPixels: 150, animations: "disabled", caret: "hide", stylePath: "./e2e/screenshot.css" },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
  },
  webServer: {
    command: `"${python}" -m uvicorn net.app:app --port ${PORT}`,
    cwd: "../server",
    url: `http://127.0.0.1:${PORT}/api/content`,
    // An empty art folder: screenshots use the built-in art, not whatever you've added.
    // Likewise the music: two short silent test tracks, not your library; and no sound
    // effect files (a missing folder), so skills use their built-in sounds.
    env: {
      SGS_BOT_DELAY: "0.1",
      SGS_ANIM_PAUSE: "0", // (the game doesn't wait for animations in tests)
      SGS_ART_DIR: "../client/e2e/art",
      SGS_MUSIC_DIR: "../client/e2e/music",
      SGS_SFX_DIR: "../client/e2e/sfx",
    },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

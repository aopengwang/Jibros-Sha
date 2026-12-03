import { afterEach, describe, expect, it, vi } from "vitest";

const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeAudio() {
  const attrs = new Map<string, string>();
  const el = {
    className: "",
    dataset: {} as Record<string, string>,
    loop: false,
    volume: 1,
    paused: false,
    src: "",
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => (k === "src" ? (el.src || null) : attrs.get(k) ?? null),
    removeAttribute: (k: string) => {
      attrs.delete(k);
      if (k === "src") el.src = "";
    },
    addEventListener: () => {},
    play: () => Promise.resolve(),
    pause: () => {
      el.paused = true;
    },
  };
  return el;
}

describe("music ducking", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("fades BGM out until the effect finishes, then fades back in", async () => {
    const audioEl = fakeAudio();
    vi.stubGlobal("document", {
      createElement: () => audioEl,
      body: { appendChild: () => {} },
    });
    vi.stubGlobal("window", {
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    const music = await import("./music");
    music.setMusicActive(true);
    music.setMusicVolume(0.5);
    // give it a playable track via loadMusic isn't needed if we stub fetch, so let's stub fetch:
    vi.stubGlobal("fetch", () =>
      Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: "t1.mp3", name: "t1", url: "/music/t1.mp3" }]) }),
    );
    await music.loadMusic();
    music.setTrack("t1.mp3");
    expect(audioEl.volume).toBe(0.25);

    // Without requestAnimationFrame, fadeTo snaps directly, which lets us verify state & overlap cleanly.
    let finish1 = () => {};
    let finish2 = () => {};
    music.duckMusic(new Promise<void>((r) => (finish1 = r)));
    expect(audioEl.volume).toBe(0);

    // Overlapping second duck keeps BGM at 0 even after the first finishes.
    music.duckMusic(new Promise<void>((r) => (finish2 = r)));
    finish1();
    await tick();
    expect(audioEl.volume).toBe(0);

    // Changing volume while ducked updates the restored target without un-ducking early.
    music.setMusicVolume(0.75);
    expect(audioEl.volume).toBe(0);

    finish2();
    await tick();
    expect(audioEl.volume).toBe(0.375);
  });

  it("ramps volume smoothly across animation frames", async () => {
    const audioEl = fakeAudio();
    let now = 0;
    let nextId = 1;
    const rafs = new Map<number, (t: number) => void>();
    vi.stubGlobal("performance", { now: () => now });
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
      const id = nextId++;
      rafs.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafs.delete(id);
    });
    vi.stubGlobal("document", {
      createElement: () => audioEl,
      body: { appendChild: () => {} },
    });
    vi.stubGlobal("window", {
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal("fetch", () =>
      Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: "t1.mp3", name: "t1", url: "/music/t1.mp3" }]) }),
    );

    const music = await import("./music");
    music.setMusicActive(true);
    music.setMusicVolume(0.8);
    await music.loadMusic();
    music.setTrack("t1.mp3");
    expect(audioEl.volume).toBe(0.4);

    const stepFrames = (dt: number) => {
      now += dt;
      const pending = [...rafs.entries()];
      rafs.clear();
      for (const [, cb] of pending) cb(now);
    };

    let finish = () => {};
    music.duckMusic(new Promise<void>((r) => (finish = r)), 200, 400);

    stepFrames(100);
    expect(audioEl.volume).toBeCloseTo(0.2, 5);
    stepFrames(100);
    expect(audioEl.volume).toBe(0);

    finish();
    await tick();
    stepFrames(200);
    expect(audioEl.volume).toBeCloseTo(0.2, 5);
    stepFrames(200);
    expect(audioEl.volume).toBe(0.4);
  });

  it("does not play BGM on start menu / lobby until table is active, and stops when leaving", async () => {
    const audioEl = fakeAudio();
    let created = 0;
    vi.stubGlobal("document", {
      createElement: () => {
        created++;
        return audioEl;
      },
      body: { appendChild: () => {} },
    });
    vi.stubGlobal("window", {
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal("fetch", () =>
      Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: "t1.mp3", name: "t1", url: "/music/t1.mp3" }]) }),
    );

    const music = await import("./music");
    await music.loadMusic();
    music.setTrack("t1.mp3");
    expect(created).toBe(0);
    expect(audioEl.src).toBe("");

    music.setMusicActive(true);
    expect(created).toBe(1);
    expect(audioEl.src).toBe("/music/t1.mp3");
    expect(audioEl.paused).toBe(false);

    music.setMusicActive(false);
    expect(audioEl.paused).toBe(true);
    expect(audioEl.src).toBe("");
  });
});

// Screenshots a batch of local HTML documents in ONE headless Chrome.
//
// Chrome's cold start dominates this pipeline: launching the browser costs
// ~3s, while actually rendering and capturing a 1440x900 page costs tens of
// milliseconds. The obvious `--screenshot=out.png <url>` one-shot pays that
// 3s for every single capture, and launching several at once barely helps —
// the startups contend (8 concurrent launches measured only ~2x faster than
// 8 serial ones). So instead: pay the startup once, then drive the running
// browser over DevTools Protocol, one tab per document, all concurrent.
//
// The captures must stay byte-identical to the one-shot flag's output, since
// the pixel comparison is the entire point — hence the same rendering flags,
// an explicit deviceScaleFactor of 1, and waiting on both `load` and
// `document.fonts.ready` before capturing (the one-shot form waits for load
// implicitly, and every frame here is font-dependent).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export type Shot = { url: string; out: string; width: number; height: number };

type Pending = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

/** Waits for a condition, polling, so we don't race Chrome's startup. */
const until = async <T>(
  probe: () => Promise<T | undefined>,
  what: string,
): Promise<T> => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
};

/** A DevTools Protocol connection to one browser, multiplexed over one socket. */
class Cdp {
  #socket: WebSocket;
  #nextId = 1;
  #pending = new Map<number, Pending>();
  // Session-scoped one-shot event waiters, keyed `${sessionId}:${method}`.
  #waiters = new Map<string, Array<() => void>>();

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener("message", (event) =>
      this.#receive(String(event.data)),
    );
  }

  static async connect(wsUrl: string): Promise<Cdp> {
    const socket = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener(
        "error",
        () => reject(new Error(`cannot connect to ${wsUrl}`)),
        {
          once: true,
        },
      );
    });
    return new Cdp(socket);
  }

  #receive(raw: string): void {
    const message = JSON.parse(raw) as {
      id?: number;
      method?: string;
      sessionId?: string;
      result?: unknown;
      error?: { message: string };
    };

    if (message.id !== undefined) {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
      return;
    }

    if (message.method) {
      const key = `${message.sessionId ?? ""}:${message.method}`;
      const waiting = this.#waiters.get(key);
      if (waiting?.length) waiting.shift()?.();
    }
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, {
        resolve: resolve as (r: unknown) => void,
        reject,
      });
      this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  /** Resolves on the next `method` event for `sessionId`. Register BEFORE the
   *  command that triggers it, or the event can arrive while we aren't looking. */
  once(sessionId: string, method: string): Promise<void> {
    const key = `${sessionId}:${method}`;
    return new Promise<void>((resolve) => {
      const waiting = this.#waiters.get(key) ?? [];
      waiting.push(resolve);
      this.#waiters.set(key, waiting);
    });
  }

  close(): void {
    this.#socket.close();
  }
}

const capture = async (cdp: Cdp, shot: Shot): Promise<void> => {
  const { targetId } = await cdp.send<{ targetId: string }>(
    "Target.createTarget",
    {
      url: "about:blank",
    },
  );
  const { sessionId } = await cdp.send<{ sessionId: string }>(
    "Target.attachToTarget",
    {
      targetId,
      flatten: true,
    },
  );

  try {
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      {
        width: shot.width,
        height: shot.height,
        deviceScaleFactor: 1,
        mobile: false,
      },
      sessionId,
    );

    const loaded = cdp.once(sessionId, "Page.loadEventFired");
    await cdp.send("Page.navigate", { url: shot.url }, sessionId);
    await loaded;

    // Fonts load asynchronously and every frame is font-dependent, so a
    // capture racing `document.fonts.ready` would screenshot fallback glyphs.
    await cdp.send(
      "Runtime.evaluate",
      {
        expression: "document.fonts.ready.then(() => true)",
        awaitPromise: true,
      },
      sessionId,
    );

    const { data } = await cdp.send<{ data: string }>(
      "Page.captureScreenshot",
      { format: "png" },
      sessionId,
    );
    await Bun.write(shot.out, Buffer.from(data, "base64"));
  } finally {
    await cdp.send("Target.closeTarget", { targetId });
  }
};

/** Screenshots every shot concurrently in a single browser, then tears it down. */
export const screenshotAll = async (shots: readonly Shot[]): Promise<void> => {
  if (!shots.length) return;

  // Headless Chrome's compositor surface is the WINDOW size (800x600 by
  // default), and per-tab `Emulation.setDeviceMetricsOverride` doesn't grow
  // it — a viewport larger than the surface captures the surface tiled across
  // the frame rather than the page. So the window has to be at least as big as
  // the largest viewport we intend to emulate.
  const windowWidth = Math.max(...shots.map((s) => s.width));
  const windowHeight = Math.max(...shots.map((s) => s.height));

  const profile = await mkdtemp(join(tmpdir(), "design-shot-"));
  const chrome = Bun.spawn(
    [
      CHROME,
      "--headless",
      "--disable-gpu",
      "--force-device-scale-factor=1",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      `--window-size=${windowWidth},${windowHeight}`,
      `--user-data-dir=${profile}`,
      // Port 0 means "pick a free one"; Chrome writes the real port to
      // DevToolsActivePort, so parallel runs can't collide on a fixed port.
      "--remote-debugging-port=0",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );

  try {
    const port = await until(async () => {
      const file = Bun.file(join(profile, "DevToolsActivePort"));
      if (!(await file.exists())) return undefined;
      const line = (await file.text()).split("\n")[0]?.trim();
      return line ? Number(line) : undefined;
    }, "Chrome's DevTools port");

    const { webSocketDebuggerUrl } = await until(async () => {
      try {
        return (await (
          await fetch(`http://127.0.0.1:${port}/json/version`)
        ).json()) as {
          webSocketDebuggerUrl: string;
        };
      } catch {
        return undefined;
      }
    }, "Chrome's DevTools endpoint");

    const cdp = await Cdp.connect(webSocketDebuggerUrl);
    try {
      await Promise.all(shots.map((shot) => capture(cdp, shot)));
    } finally {
      cdp.close();
    }
  } finally {
    chrome.kill();
    await chrome.exited;
    await rm(profile, { recursive: true, force: true });
  }
};

// The font files are referenced by absolute file:// URL, so Chrome needs no
// special access beyond the default for local pages.
export const fileUrl = (path: string): string => `file://${path}`;

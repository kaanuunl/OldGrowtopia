import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type CdpResult = { result?: { value?: unknown }; exceptionDetails?: unknown };

/** Exercise hydrated forms, including their client-side ActionForm wrapper. */
export async function economyBrowser(base: string, cookies: Record<string, string>, fixtureDir: string) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base), "Browser purchases require the isolated loopback fixture");
  // Each invocation needs a fresh DevTools port file, even within the same suite.
  const profile = fs.mkdtempSync(path.join(fixtureDir, "browser-"));
  const child = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "about:blank",
  ], { windowsHide: true, stdio: "ignore" });
  let socket: WebSocket | undefined;
  let startError: Error | undefined;
  child.once("error", error => { startError = error; });
  const close = async () => {
    if (socket?.readyState === WebSocket.OPEN) {
      await send("Network.clearBrowserCookies").catch(() => {});
      await send("Browser.close").catch(() => {});
    }
    socket?.close();
    if (child.exitCode === null) child.kill();
  };
  let sequence = 0;
  const pending = new Map<number, { resolve: (r: CdpResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let observedAction: { requestId?: string; done: boolean; status?: number; failed?: string } | undefined;
  function send(method: string, params: object = {}): Promise<CdpResult> {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Fixture browser timed out: ${method}`)); }, 30000);
      pending.set(id, { resolve, reject, timer });
      socket!.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression: string) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert(!result.exceptionDetails, "Fixture page script failed");
    return result.result?.value;
  }
  async function until(test: () => Promise<unknown>, label: string) {
    for (let n = 0; n < 120; n++) {
      if (await test()) return;
      await delay(250);
    }
    throw new Error(`Fixture browser did not finish ${label}`);
  }
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    await until(async () => { if (startError) throw startError; return fs.existsSync(portFile); }, "startup");
    const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]);
    const targets: { type: string; webSocketDebuggerUrl: string }[] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = targets.find(t => t.type === "page");
    assert(target, "Fixture browser page missing");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      socket!.addEventListener("open", () => resolve(), { once: true });
      socket!.addEventListener("error", () => reject(new Error("Fixture browser connection failed")), { once: true });
    });
    socket.addEventListener("message", event => {
      const data = JSON.parse(String(event.data));
      if (data.id) {
        const call = pending.get(data.id);
        if (!call) return;
        pending.delete(data.id); clearTimeout(call.timer);
        data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result);
      } else if (observedAction) {
        const p = data.params;
        if (data.method === "Network.requestWillBeSent" && p.request.url.startsWith(base + "/") && ["/market", "/panel/store", "/panel"].includes(new URL(p.request.url).pathname) && p.request.method === "POST") observedAction.requestId = p.requestId;
        if (p?.requestId === observedAction.requestId) {
          if (data.method === "Network.responseReceived") observedAction.status = p.response.status;
          if (data.method === "Network.loadingFinished") observedAction.done = true;
          if (data.method === "Network.loadingFailed") { observedAction.failed = p.errorText; observedAction.done = true; }
        }
      }
    });
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    return {
      async editUser(role: "ADMIN" | "DEVELOPER", fields: Record<string, string>) {
        await send("Network.setCookie", { name: "ogt_session", value: cookies[role].slice("ogt_session=".length), url: base + "/", path: "/", httpOnly: true, sameSite: "Lax" });
        await send("Page.navigate", { url: base + "/panel?player=HttpPlayer" });
        const selector = 'form:has(input[name="growId"]):has(input[name="oldTokens"])';
        await until(() => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)})?.querySelector('input[name=growId]');return document.readyState==='complete' && !!e && Object.keys(e).some(k=>k.startsWith('__reactProps$'))})()`), "staff form hydration");
        const credentialFields = Number(await evaluate(`document.querySelector(${JSON.stringify(selector)}).querySelectorAll('[name=password],[name=email],[name=clearEmail]').length`));
        for (const [key, value] of Object.entries(fields)) {
          await evaluate(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});let e=f.querySelector('[name="'+${JSON.stringify(key)}+'"]');if(!e){e=document.createElement('input');e.type='hidden';e.name=${JSON.stringify(key)};f.appendChild(e)}if(e.type==='checkbox'){e.checked=true;}e.value=${JSON.stringify(value)};f.noValidate=true;})()`);
        }
        observedAction = { done: false };
        await evaluate(`document.querySelector(${JSON.stringify(selector)}).requestSubmit()`);
        await until(async () => observedAction?.done, "staff edit response");
        assert.equal(observedAction.status, 200, "Staff edit HTTP status");
        if (observedAction.failed) assert.equal(observedAction.failed, "net::ERR_ABORTED");
        await until(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})?.querySelector('[role=status]')`), "staff edit feedback");
        return { credentialFields, feedback: String(await evaluate(`document.querySelector(${JSON.stringify(selector)}).querySelector('[role=status]').innerText`)) };
      },
      async openPayout(width = 1440) {
        await send("Network.setCookie", { name: "ogt_session", value: cookies.PLAYER.slice("ogt_session=".length), url: base + "/", path: "/", httpOnly: true, sameSite: "Lax" });
        await send("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 844 : 1000, deviceScaleFactor: 1, mobile: false });
        await send("Page.navigate", { url: base + "/panel/store" });
        await until(() => evaluate(`(()=>{const e=document.querySelector('#payout-tokens');return document.readyState==='complete' && !!e && Object.keys(e).some(k=>k.startsWith('__reactProps$'))})()`), "payout hydration");
      },
      async payoutQuote(amount: string, screenshot?: string) {
        await evaluate("document.querySelector('#payout-tokens').focus()");
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        if (amount) await send("Input.insertText", { text: amount });
        await delay(100);
        await evaluate("document.querySelector('#withdrawal').scrollIntoView({block:'start'});scrollBy(0,-90)");
        const result = await evaluate(`(()=>{const e=document.querySelector('#payout-tokens');const q=document.querySelector('#payout-quote');return {
          amount:e.value, valid:e.validity.valid, text:q.innerText,
          net:q.querySelector('[data-payout-net]')?.dataset.payoutNet??null,
          fee:q.querySelector('[data-payout-fee]')?.dataset.payoutFee??null,
          remaining:q.querySelector('[data-payout-remaining]')?.dataset.payoutRemaining??null,
          warning:!!q.querySelector('[data-payout-warning]'), overflow:document.documentElement.scrollWidth>innerWidth+1
        }})()`);
        if (screenshot) {
          await evaluate("document.fonts.ready.then(()=>true)");
          await delay(200);
          const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }) as unknown as { data: string };
          fs.writeFileSync(path.join(fixtureDir, screenshot + ".png"), Buffer.from(image.data, "base64"));
        }
        return result as { amount: string; valid: boolean; text: string; net: string | null; fee: string | null; remaining: string | null; warning: boolean; overflow: boolean };
      },
      async submitPayout(expectSuccess = true, bypassMinimum = false) {
        await evaluate(`document.querySelector('#payout-address').value='0x'+'a'.repeat(40)`);
        if (bypassMinimum) await evaluate("document.querySelector('[data-payout-calculator] form').noValidate=true");
        observedAction = { done: false };
        await evaluate("document.querySelector('[data-payout-calculator] form').requestSubmit()");
        await until(async () => observedAction?.done, "payout response");
        assert.equal(observedAction.status, 200, "Payout HTTP status");
        if (observedAction.failed) assert.equal(observedAction.failed, "net::ERR_ABORTED");
        await until(() => evaluate(expectSuccess ? "!document.querySelector('#payout-tokens') && !!document.querySelector('#withdrawal button:disabled')" : "!!document.querySelector('[data-payout-calculator] form [role=status]')"), expectSuccess ? "pending withdrawal" : "withdrawal rejection");
      },
      async post(fields: Record<string, string>, role = "PLAYER", packId = "custom") {
        assert.equal(role, "PLAYER", "Browser purchase tests use only the fixture player");
        const playerCookie = cookies.PLAYER.slice("ogt_session=".length);
        await send("Network.setCookie", { name: "ogt_session", value: playerCookie, url: base + "/", path: "/", httpOnly: true, sameSite: "Lax" });
        await send("Page.navigate", { url: base + "/market" });
        // A document can finish streaming before React attaches its event handlers.
        await until(() => evaluate(`(()=>{const e=document.querySelector('[data-custom-exchange] input[name=tokens]');return document.readyState==='complete' && !!e && Object.keys(e).some(k=>k.startsWith('__reactProps$'))})()`), "form hydration");
        const originalSelector = `form:has(input[name="packId"][value="${packId}"])`;
        assert.equal(await evaluate(`!!document.querySelector(${JSON.stringify(originalSelector)})`), true, `Real ${packId} form missing`);
        await evaluate(`document.querySelector(${JSON.stringify(originalSelector)}).setAttribute('data-economy-test','')`);
        const selector = "form[data-economy-test]";
        if (fields.tokens !== undefined) {
          await evaluate(`document.querySelector(${JSON.stringify(selector)}).querySelector('input[name=tokens]').focus()`);
          await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
          await send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
          await send("Input.insertText", { text: fields.tokens });
        }
        if (fields.kind !== undefined) {
          // The custom form sells locks only now (a hidden kind=WL): another kind is a tampered request
          await evaluate(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});const e=f.querySelector('select[name=kind]')||f.querySelector('input[name=kind]');e.value=${JSON.stringify(fields.kind)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
        }
        await delay(50);
        // Tampering cases deliberately change the native submitted hidden fields.
        for (const [key, value] of Object.entries(fields).filter(([key]) => key !== "tokens" && key !== "kind")) {
          await evaluate(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});let e=f.querySelector('input[name="'+${JSON.stringify(key)}+'"]');if(!e){e=document.createElement('input');e.name=${JSON.stringify(key)};e.type='hidden';f.appendChild(e)}e.value=${JSON.stringify(value)}})()`);
        }
        observedAction = { done: false };
        await evaluate(`document.querySelector(${JSON.stringify(selector)}).requestSubmit()`);
        await until(async () => observedAction?.done, "purchase response");
        fs.appendFileSync(path.join(fixtureDir, "browser-actions.jsonl"), JSON.stringify(observedAction) + "\n");
        // React can cancel the remaining Flight stream after consuming the result.
        // Accept that only with a successful HTTP response AND rendered feedback below.
        if (observedAction.failed) assert.equal(observedAction.failed, "net::ERR_ABORTED", "Fixture purchase network failure");
        assert(observedAction.status && observedAction.status < 400, `Purchase HTTP status ${observedAction.status}`);
        await until(() => evaluate("!!document.querySelector('form [role=status]')"), "purchase feedback");
        return { status: observedAction.status, text: String(await evaluate("document.body.innerText")), pathname: String(await evaluate("location.pathname")) };
      },
      close,
    };
  } catch (error) { await close(); throw error; }
}

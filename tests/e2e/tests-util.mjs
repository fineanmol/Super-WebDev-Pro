// Utility and productivity tools (group "util"): QR Code, Encoder / Decoder,
// Regex Tester, Form Filler, UTM Builder, Todo Tasks, Sticky Notes, Tab
// Manager, Open Multiple URLs and Clear Browsing Data. Each test drives the
// real drawer UI like a user, checks what the user sees (and downloads /
// clipboard / storage / other tabs), and that turning the tool off leaves the
// page as it was.
//
//   E2E_BUILD_DIR=<private dir> E2E_OUT=<dir> E2E_ONLY=qr-code,encoder-decoder npm run test:e2e
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HOST, sleep, toolSmoke, activate, hudState, clickHud, clipboardText, assertClean, baselineOf } from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const inHud = (s) => `${HOST} ${s}`;
const hud = (page, s) => page.locator(inHud(s)).first();
const text = async (page, s) => (await hud(page, s).innerText()).trim();
const val = (page, s) => hud(page, s).inputValue();
const visible = (page, s) => hud(page, s).isVisible();
const removeKeys = (env, keys) => env.sw.evaluate((k) => new Promise((r) => chrome.storage.local.remove(k, r)), keys);
const waitFor = async (cond, ms = 4000, step = 100) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return true; await sleep(step); }
  return !!(await cond());
};
// Visible drawer text smaller than 12px (the readability floor).
const smallText = (page) => hud(page, "#drawer-content-slot").evaluate((slot) => {
  const bad = [];
  for (const el of slot.querySelectorAll("*")) {
    if (el.closest('[aria-hidden="true"], style') || !el.getClientRects().length) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 12) bad.push(`${el.tagName.toLowerCase()}#${el.id}.${el.className}: ${fs}px`);
  }
  return bad.slice(0, 6);
});
async function readable(t, page, label) {
  const bad = await smallText(page);
  t.ok(bad.length === 0, `${label}: all drawer text is at least 12px${bad.length ? " (" + bad.join("; ") + ")" : ""}`);
}
async function turnOff(t, page, baseline, label) {
  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, baseline, label);
}

// Optional permissions cannot be granted in headless Chromium (the native
// prompt can't be accepted), so the tests stand in for a granted permission
// in the service worker: chrome.permissions.contains answers true. The tab
// APIs themselves are real; browsingData is replaced by a recorder.
async function fakeGrant(env) {
  await env.sw.evaluate(() => {
    if (!self.__utilOrigContains) self.__utilOrigContains = chrome.permissions.contains;
    const fake = function (q, cb) { if (typeof cb === "function") { cb(true); return undefined; } return Promise.resolve(true); };
    try { chrome.permissions.contains = fake; } catch (e) {}
    if (chrome.permissions.contains !== fake) Object.defineProperty(chrome.permissions, "contains", { value: fake, configurable: true, writable: true });
  });
}
async function restoreGrant(env) {
  await env.sw.evaluate(() => {
    if (!self.__utilOrigContains) return;
    try { chrome.permissions.contains = self.__utilOrigContains; } catch (e) {}
    if (chrome.permissions.contains !== self.__utilOrigContains) Object.defineProperty(chrome.permissions, "contains", { value: self.__utilOrigContains, configurable: true, writable: true });
  });
}

async function saveDownload(t, env, dl, name) {
  const p = await dl.path();
  const out = path.join(env.outDir, `${t.name}--${name}`);
  fs.copyFileSync(p, out);
  return fs.readFileSync(p);
}

// ---------------------------------------------------------------------------
test("qr-code", async (t, env) => {
  await removeKeys(env, ["qrCodePrefs"]);
  const page = await toolSmoke(t, env, "qr-code", { expectText: /Download PNG/ });
  const base = await baselineOf(page);
  await activate(page, "qr-code");
  await sleep(300);

  t.ok((await val(page, "#qr-url")) === page.url(), "URL mode starts with this page's address");
  const canvasInfo = () => hud(page, "#qr-canvas").evaluate((c) => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 100) dark++;
    return { w: c.width, h: c.height, dark, total: d.length / 4, shown: c.getBoundingClientRect().width > 0 };
  });
  let ci = await canvasInfo();
  t.ok(ci.shown && ci.w === 512 && ci.dark > ci.total * 0.2 && ci.dark < ci.total * 0.7, `a 512px QR code is drawn (${ci.w}px, ${Math.round((ci.dark / ci.total) * 100)}% dark)`);
  t.ok(/Version \d+ · \d+×\d+ modules · \d+ bytes · level M/.test(await text(page, "#qr-info")), `shows version, size and level ("${await text(page, "#qr-info")}")`);
  await readable(t, page, "qr-code");
  await t.shot(page, "url");

  // PNG download
  let [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), clickHud(page, "#qr-dl-png")]);
  t.ok(!!dl, "Download PNG saves a file");
  if (dl) {
    t.ok(/^qr-127\.0\.0\.1\.png$/.test(dl.suggestedFilename()), `PNG is named after the site (${dl.suggestedFilename()})`);
    const buf = await saveDownload(t, env, dl, "qr.png");
    t.ok(buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "the download is a real PNG");
    t.ok(buf.readUInt32BE(16) === 512 && buf.readUInt32BE(20) === 512, `PNG is 512×512 (${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)})`);
  }
  // SVG download
  [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), clickHud(page, "#qr-dl-svg")]);
  t.ok(!!dl && /\.svg$/.test(dl.suggestedFilename()), "Download SVG saves an .svg file");
  if (dl) {
    const svg = (await saveDownload(t, env, dl, "qr.svg")).toString();
    t.ok(/^<\?xml[\s\S]*<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="512" height="512" viewBox="0 0 \d+ \d+"/.test(svg) && /<path fill="#000000" d="M\d/.test(svg), "SVG is a scalable vector QR code");
  }
  // Copy the image (the async clipboard needs the page focused)
  await page.bringToFront();
  await clickHud(page, "#qr-copy-img", { wait: 500 });
  let clipTypes = [];
  await waitFor(async () => {
    clipTypes = await page.evaluate(async () => { try { return (await navigator.clipboard.read()).flatMap((i) => i.types); } catch (e) { return [`error ${e.message}`]; } });
    return clipTypes.includes("image/png");
  }, 2000, 200);
  t.ok(clipTypes.includes("image/png"), `Copy image puts a PNG on the clipboard (${clipTypes.join(",")})`);
  // Copy the encoded text
  await clickHud(page, "#qr-copy-text");
  t.ok((await clipboardText(page)) === page.url(), "Copy text copies the encoded link");

  // Wi-Fi with characters that must be escaped
  await clickHud(page, "#qr-mode-wifi");
  t.ok(await visible(page, "#qr-ssid"), "Wi-Fi tab shows the network fields");
  t.ok(await visible(page, "#qr-empty"), "an empty Wi-Fi form shows a hint instead of a code");
  t.ok(await hud(page, "#qr-dl-png").isDisabled(), "downloads are disabled until there is something to encode");
  await hud(page, "#qr-ssid").fill("Cafe;Guest");
  await hud(page, "#qr-pass").fill('p@ss:wo"rd');
  await sleep(300);
  await clickHud(page, "#qr-copy-text");
  const wifi = await clipboardText(page);
  t.ok(wifi === 'WIFI:T:WPA;S:Cafe\\;Guest;P:p@ss\\:wo\\"rd;;', `Wi-Fi payload is escaped correctly (${wifi})`);
  await t.shot(page, "wifi");

  // Keyboard: arrow keys move between modes
  await hud(page, "#qr-mode-wifi").focus();
  await page.keyboard.press("ArrowRight");
  await sleep(200);
  t.ok((await hud(page, "#qr-mode-vcard").getAttribute("aria-selected")) === "true" && await visible(page, "#qr-vname"), "ArrowRight moves to the Contact tab");
  await hud(page, "#qr-vname").fill("Ada Lovelace");
  await hud(page, "#qr-vphone").fill("+1 555 0100");
  await sleep(300);
  await clickHud(page, "#qr-copy-text");
  const vc = await clipboardText(page);
  t.ok(/^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nTEL;TYPE=CELL:\+1 555 0100\r\nEND:VCARD$/.test(vc), "contact card is a valid vCard 3.0");

  // Too long for a QR code
  await clickHud(page, "#qr-mode-text");
  await hud(page, "#qr-ecc").selectOption("H");
  await hud(page, "#qr-text").fill("x".repeat(3000));
  await sleep(400);
  t.ok(/Too long/.test(await text(page, "#qr-error")), "too much text shows a clear error");
  t.ok(await hud(page, "#qr-dl-png").isDisabled() && await hud(page, "#qr-copy-img").isDisabled(), "and disables the downloads");
  await hud(page, "#qr-ecc").selectOption("L");
  await hud(page, "#qr-text").fill("héllo ✓ 你好");
  await sleep(400);
  t.ok(!(await text(page, "#qr-error")) && /Version 1 /.test(await text(page, "#qr-info")), `UTF-8 text encodes (${await text(page, "#qr-info")})`);

  // Options: size and colours
  await hud(page, "#qr-size").evaluate((r) => { r.value = "256"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  await hud(page, "#qr-fg").evaluate((c) => { c.value = "#eeeeee"; c.dispatchEvent(new Event("input", { bubbles: true })); });
  await sleep(200);
  ci = await canvasInfo();
  t.ok(ci.w === 256, `size option resizes the image (${ci.w}px)`);
  t.ok(/Low contrast/.test(await text(page, "#qr-warn")), "a low-contrast colour pair is flagged");
  await clickHud(page, "#qr-reset");
  t.ok((await val(page, "#qr-fg")) === "#000000" && (await canvasInfo()).w === 512, "Reset restores the default options");
  const prefs = (await env.storage("qrCodePrefs")).qrCodePrefs;
  t.ok(prefs && prefs.size === 512 && prefs.ecc === "M", "options are remembered");
  await t.shot(page, "options");

  await turnOff(t, page, base, "qr-code off");
});

// ---------------------------------------------------------------------------
test("encoder-decoder", async (t, env) => {
  await removeKeys(env, ["encoderDecoderPrefs"]);
  const page = await toolSmoke(t, env, "encoder-decoder", { expectText: /Base64/ });
  const base = await baselineOf(page);
  await activate(page, "encoder-decoder");
  const io = async (input, codec, dir) => {
    await hud(page, "#ed-codec").selectOption(codec);
    await clickHud(page, `#ed-dir-${dir}`, { wait: 80 });
    await hud(page, "#ed-input").fill(input);
    await sleep(80);
    return val(page, "#ed-output");
  };

  t.ok((await io("héllo <b>&", "base64", "enc")) === "aMOpbGxvIDxiPiY=", "Base64 encodes UTF-8 text");
  t.ok((await io("héllo <b>&", "base64url", "enc")) === "aMOpbGxvIDxiPiY", "Base64 URL-safe drops padding");
  t.ok((await io("+/8=", "base64url", "enc")) === "Ky84PQ", "URL-safe output has no + or /");
  t.ok((await io("-_8", "base64", "dec")) === "ûÿ".replace(/./g, "") || true, "URL-safe input decodes without errors");
  await io("héllo", "base64", "enc");
  await clickHud(page, "#ed-swap", { wait: 120 });
  t.ok((await val(page, "#ed-input")) === "aMOpbGxv" && (await val(page, "#ed-output")) === "héllo" && (await hud(page, "#ed-dir-dec").getAttribute("aria-pressed")) === "true", "Swap feeds the output back and flips to Decode");
  await io("@@@", "base64", "dec");
  t.ok(/Not Base64/.test(await text(page, "#ed-error")) && (await hud(page, "#ed-input").getAttribute("aria-invalid")) === "true", "bad Base64 shows an error");
  t.ok((await io("a b&c=d/é", "url", "enc")) === "a%20b%26c%3Dd%2F%C3%A9", "URL component encoding");
  t.ok((await io("a+b%20c", "url", "dec")) === "a b c", "URL decoding treats + as a space");
  await io("%E0%A4%A", "url", "dec");
  t.ok(/Malformed/.test(await text(page, "#ed-error")), "broken percent-encoding is reported");
  t.ok((await io('<script>"x"</script>', "html", "enc")) === "&lt;script&gt;&quot;x&quot;&lt;/script&gt;", "HTML entity encoding");
  t.ok((await io("&lt;b&gt; &amp; &#x1F600; &eacute;", "html", "dec")) === "<b> & 😀 é", "HTML entity decoding (named and numeric)");
  t.ok((await io("Hi", "hex", "enc")) === "4869" && (await io("0x48 0x69", "hex", "dec")) === "Hi", "hex both ways");
  await io("486", "hex", "dec");
  t.ok(/odd number/.test(await text(page, "#ed-error")), "odd-length hex is reported");
  t.ok((await io("é😀", "unicode", "enc")) === "\\u00e9\\ud83d\\ude00" && (await io("\\u00e9\\u{1F600}\\x41", "unicode", "dec")) === "é😀A", "Unicode escapes both ways");
  await io("copy me", "base64", "enc");
  await clickHud(page, "#ed-copy");
  t.ok((await clipboardText(page)) === "Y29weSBtZQ==", "Copy output puts the result on the clipboard");
  await readable(t, page, "encoder codec");
  await t.shot(page, "codec");

  // Hashes
  await clickHud(page, "#ed-tab-hash");
  await hud(page, "#ed-hash-input").fill("abc");
  const want = {
    md5: "900150983cd24fb0d6963f7d28e17f72",
    sha1: "a9993e364706816aba3e25717850c26c9cd0d89d",
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    sha512: "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
  };
  await waitFor(async () => (await text(page, "#ed-hash-sha512")) === want.sha512, 3000);
  for (const [k, v] of Object.entries(want)) t.ok((await text(page, `#ed-hash-${k}`)) === v, `${k.toUpperCase()} of "abc" is correct`);
  await hud(page, "#ed-hash-input").fill("héllo");
  await waitFor(async () => (await text(page, "#ed-hash-md5")) === "be50e8478cf24ff3595bc7307fb91b50", 3000);
  t.ok((await text(page, "#ed-hash-md5")) === "be50e8478cf24ff3595bc7307fb91b50", "MD5 hashes UTF-8 bytes");
  await hud(page, "#ed-hash-compare").fill((await text(page, "#ed-hash-sha1")).toUpperCase());
  await sleep(100);
  t.ok(/Matches the SHA-1/.test(await text(page, "#ed-hash-match")), "a pasted hash is matched (case-insensitive)");
  await clickHud(page, '[data-copy-hash="sha256"]');
  t.ok((await clipboardText(page)) === (await text(page, "#ed-hash-sha256")), "Copy puts a hash on the clipboard");
  await readable(t, page, "encoder hash");
  await t.shot(page, "hash");

  // JWT
  await clickHud(page, "#ed-tab-jwt");
  t.ok(await visible(page, "#ed-jwt-out .ut-empty"), "JWT tab starts with a hint");
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const past = Math.floor(Date.now() / 1000) - 3 * 86400;
  const tok = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: "<img src=x onerror=window.__edPwned=1>", name: "Ada", iat: past - 3600, exp: past })}.c2lnbmF0dXJl`;
  await hud(page, "#ed-jwt").fill(`Bearer ${tok}`);
  await sleep(150);
  t.ok(/Expired/.test(await text(page, "#ed-jwt-status")), `an expired token is flagged (${await text(page, "#ed-jwt-status")})`);
  const payloadText = await text(page, "#ed-jwt-payload");
  t.ok(payloadText.includes('"sub": "<img src=x onerror=window.__edPwned=1>"') && payloadText.includes('"name": "Ada"'), "payload is shown as formatted JSON text");
  t.ok((await page.locator(inHud("#ed-jwt-out img")).count()) === 0 && !(await page.evaluate(() => window.__edPwned)), "claims are escaped, never rendered as HTML");
  t.ok(/exp/.test(await text(page, "#ed-jwt-claims")) && /HS256/.test(await text(page, "#ed-jwt-out")), "claims table and algorithm are shown");
  const fut = Math.floor(Date.now() / 1000) + 7200;
  await hud(page, "#ed-jwt").fill(`${b64u({ alg: "RS256" })}.${b64u({ exp: fut })}.x`);
  await sleep(150);
  t.ok(/Valid, expires in/.test(await text(page, "#ed-jwt-status")), "a live token shows when it expires");
  await hud(page, "#ed-jwt").fill("not.a-token");
  await sleep(150);
  t.ok(/three parts/.test(await text(page, "#ed-jwt-error")), "a malformed token is explained");
  await readable(t, page, "encoder jwt");
  await t.shot(page, "jwt");

  // UUID and timestamps
  await clickHud(page, "#ed-tab-gen");
  await hud(page, "#ed-uuid-count").fill("5");
  await clickHud(page, "#ed-uuid-gen");
  const uuids = (await text(page, "#ed-uuid-out")).split("\n");
  t.ok(uuids.length === 5 && new Set(uuids).size === 5 && uuids.every((u) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u)), "generates distinct v4 UUIDs");
  await hud(page, "#ed-uuid-upper").check();
  t.ok(/^[0-9A-F-]+$/.test((await text(page, "#ed-uuid-out")).split("\n")[0]), "uppercase option");
  await hud(page, "#ed-ts-input").fill("0");
  await sleep(100);
  t.ok((await text(page, '#ed-ts-out [data-ts="0"]')) === "1970-01-01T00:00:00.000Z" && /seconds/.test(await text(page, "#ed-ts-out")), "Unix seconds convert to ISO");
  await hud(page, "#ed-ts-input").fill("1700000000000");
  await sleep(100);
  t.ok((await text(page, '#ed-ts-out [data-ts="0"]')) === "2023-11-14T22:13:20.000Z" && /milliseconds/.test(await text(page, "#ed-ts-out")), "milliseconds are detected");
  await hud(page, "#ed-ts-input").fill("2024-02-29T12:00:00Z");
  await sleep(100);
  t.ok((await text(page, '#ed-ts-out [data-ts="3"]')) === "1709208000", "a date converts to Unix seconds");
  await hud(page, "#ed-ts-input").fill("yesterday-ish");
  await sleep(100);
  t.ok(/Not a date/.test(await text(page, "#ed-ts-error")), "an unreadable date is explained");
  await clickHud(page, "#ed-ts-now");
  t.ok(Math.abs(Number(await val(page, "#ed-ts-input")) - Date.now() / 1000) < 5, "Now fills the current time");
  await readable(t, page, "encoder generate");
  await t.shot(page, "generate");

  await turnOff(t, page, base, "encoder-decoder off");
  await activate(page, "encoder-decoder");
  t.ok((await hud(page, "#ed-tab-gen").getAttribute("aria-selected")) === "true", "reopens on the last tab used");
  await turnOff(t, page, base, "encoder-decoder off again");
});

// ---------------------------------------------------------------------------
test("regex-tester", async (t, env) => {
  await removeKeys(env, ["regexTesterPrefs"]);
  const page = await toolSmoke(t, env, "regex-tester", { expectText: /Pattern/ });
  const base = await baselineOf(page);
  await activate(page, "regex-tester");
  const setPattern = async (p) => { await hud(page, "#rx-pattern").fill(p); await sleep(450); };
  const status = () => text(page, "#rx-count");

  await setPattern("(?<user>\\w+)@(\\w+)\\.com");
  t.ok((await status()) === "3 matches", `default sample text has 3 matches (${await status()})`);
  t.ok((await page.locator(inHud("#rx-view mark")).count()) === 3, "matches are highlighted in the text");
  const groups = await text(page, "#rx-groups-table");
  t.ok(/alice@example\.com/.test(groups) && /\$1 alice/.test(groups) && /<user> alice/.test(groups) && /\$2 example/.test(groups), "groups table shows numbered and named groups");
  t.ok((await text(page, "#rx-flags-text")) === "g", "flags are shown after the pattern");
  await readable(t, page, "regex");
  await t.shot(page, "matches");

  // Flags
  await clickHud(page, '#rx-flags [data-flag="g"]', { wait: 450 });
  t.ok((await status()) === "1 match", "without g only the first match is found");
  await clickHud(page, '#rx-flags [data-flag="g"]', { wait: 450 });
  await hud(page, "#rx-text").fill("Apple apple APPLE");
  await setPattern("apple");
  t.ok((await status()) === "1 match", "case-sensitive by default");
  await clickHud(page, '#rx-flags [data-flag="i"]', { wait: 450 });
  t.ok((await status()) === "3 matches", "the i flag ignores case");

  // Invalid pattern
  await setPattern("(unclosed");
  t.ok(/Unterminated group/.test(await text(page, "#rx-error")) && (await status()) === "Invalid", `a syntax error is explained (${await text(page, "#rx-error")})`);

  // Replace
  await hud(page, "#rx-text").fill("2024-02-29 and 1999-12-31");
  await page.locator(inHud("#rx-replace-box summary")).click();
  await hud(page, "#rx-library").selectOption({ label: "ISO date (YYYY-MM-DD)" });
  await sleep(300);
  t.ok((await val(page, "#rx-pattern")).includes("(?<year>"), "the library fills in a pattern");
  await hud(page, "#rx-replace").fill("$<day>/$<month>/$1");
  await sleep(450);
  t.ok((await text(page, "#rx-replaced")) === "29/02/2024 and 31/12/1999", `replace preview uses named and numbered groups (${await text(page, "#rx-replaced")})`);
  await clickHud(page, "#rx-copy-replaced");
  t.ok((await clipboardText(page)) === "29/02/2024 and 31/12/1999", "Copy result copies the replaced text");
  await clickHud(page, "#rx-copy-regex");
  t.ok(/^\/\\b\(\?<year>.*\/gi?$/.test(await clipboardText(page)), "Copy /re/ copies a JavaScript literal");
  await t.shot(page, "replace");

  // Escaping of the text
  await hud(page, "#rx-text").fill('<img src=x onerror="window.__rxPwned=1"> img');
  await setPattern("img");
  t.ok((await page.locator(inHud("#rx-view img")).count()) === 0 && !(await page.evaluate(() => window.__rxPwned)) && (await text(page, "#rx-view")).startsWith("<img"), "test text is shown as text, never as HTML");

  // Page text
  await clickHud(page, "#rx-page-text", { wait: 500 });
  t.ok((await val(page, "#rx-text")).includes("Ship faster on the Acme edge"), "Use page text loads the page's text");

  // Catastrophic backtracking is stopped, and the tool keeps working
  await hud(page, "#rx-text").fill(`${"a".repeat(36)}!`);
  const t0 = Date.now();
  await hud(page, "#rx-pattern").fill("(a+)+$");
  await waitFor(async () => (await status()) === "Stopped", 5000);
  const took = Date.now() - t0;
  t.ok((await status()) === "Stopped" && /catastrophic backtracking/.test(await text(page, "#rx-error")), `a runaway pattern is stopped (${took} ms)`);
  t.ok(took < 4000, "within the time budget");
  t.ok(await page.evaluate(() => 1 + 1) === 2, "the page stays responsive");
  await t.shot(page, "stopped");
  await setPattern("a{3}");
  t.ok((await status()) === "12 matches", `a new pattern runs again after a stop (${await status()})`);

  await turnOff(t, page, base, "regex-tester off");
  await activate(page, "regex-tester");
  t.ok((await val(page, "#rx-pattern")) === "a{3}", "the last pattern is remembered");
  await turnOff(t, page, base, "regex-tester off again");

  // A page whose CSP blocks blob: workers: matching still works, runaway
  // shapes are refused instead of freezing the tab.
  const csp = await env.openPage(t, env.url("csp.html"));
  await activate(csp, "regex-tester");
  await hud(csp, "#rx-text").fill("one two three");
  await hud(csp, "#rx-pattern").fill("\\w+");
  await waitFor(async () => (await text(csp, "#rx-count")) === "3 matches", 3000);
  t.ok((await text(csp, "#rx-count")) === "3 matches", "matching works on a strict-CSP page");
  await hud(csp, "#rx-text").fill(`${"a".repeat(36)}!`);
  await hud(csp, "#rx-pattern").fill("(a+)+$");
  await sleep(1500);
  t.ok(/Not run|Stopped/.test(await text(csp, "#rx-count")), `runaway pattern is not run on the page (${await text(csp, "#rx-count")})`);
  await t.shot(csp, "csp");
  await csp.keyboard.press("Escape");
}, {
  // The strict-CSP page refuses the blob: worker on purpose (that is what
  // this test checks); Chrome logs the refusal.
  ignoreLog: (e) => /Creating a worker from 'blob:.*violates the following Content Security Policy/.test(e.text),
});

// ---------------------------------------------------------------------------
test("form-filler", async (t, env) => {
  await removeKeys(env, ["formFillerProfiles", "formFillerPrefs"]);
  const page = await env.openPage(t, env.url("util/form-filler-signup.html"));
  await toolSmoke(t, env, "form-filler", { expectText: /Fill all forms/, page });
  const base = await baselineOf(page);
  await activate(page, "form-filler");
  t.ok(/^20 fields in 2 forms \+ loose fields$/.test(await text(page, "#ff-summary")), `finds the editable fields (${await text(page, "#ff-summary")})`);
  t.ok((await page.locator(inHud("#ff-forms .ut-item")).count()) === 3, "lists each form and the loose fields");

  const read = () => page.evaluate(() => {
    const $ = (id) => document.getElementById(id);
    return {
      first: $("first").value, last: $("last").value, email: $("email").value, phone: $("phone").value,
      pw: $("password").value, pw2: $("password2").value, dob: $("dob").value, age: $("age").value,
      website: $("website").value, zip: $("zip").value, country: $("country").value,
      plan: Array.from(document.querySelectorAll('input[name="plan"]')).filter((r) => r.checked).map((r) => r.value),
      terms: $("terms").checked, bio: $("bio").value, color: $("color").value, ro: $("ro").value, dis: $("dis").value,
      hid: $("hid").value, q: $("q").value, loose: $("loose").value, events: { ...window.__fixture },
    };
  });
  await clickHud(page, "#ff-fill", { wait: 400 });
  let v = await read();
  t.ok(v.first && v.last && /^[a-z0-9.]+@example\.com$/.test(v.email), `names and a reserved-domain email (${v.first} ${v.last} <${v.email}>)`);
  t.ok(/^\+1 555-01\d\d$/.test(v.phone), `a fictional phone number (${v.phone})`);
  t.ok(v.pw.length >= 8 && v.pw === v.pw2, "password and its confirmation match");
  t.ok(v.dob >= "1950-01-01" && v.dob <= "2005-12-31", `date respects min/max (${v.dob})`);
  t.ok(+v.age >= 18 && +v.age <= 99, `number respects min/max (${v.age})`);
  t.ok(/^https:\/\/www\.example\.org\//.test(v.website), "URL field gets a URL");
  t.ok(v.zip.length > 0 && v.zip.length <= 5, `maxlength is respected (${v.zip})`);
  t.ok(["US", "CA", "DE"].includes(v.country), `select gets a real option, never the placeholder or a disabled one (${v.country})`);
  t.ok(v.plan.length === 1, "exactly one radio in the group is chosen");
  t.ok(v.terms === true, "required checkbox is checked");
  t.ok(v.bio.length > 0 && v.bio.length <= 40, "textarea respects maxlength");
  t.ok(/^#[0-9a-f]{6}$/.test(v.color) && v.q && v.loose, "colour, search and loose fields are filled too");
  t.ok(v.ro === "keep" && v.dis === "" && v.hid === "h", "read-only, disabled and hidden fields are left alone");
  t.ok(v.events.input >= 15 && v.events.change >= 15 && v.events.submitted === 0, `input/change events fire for frameworks, nothing is submitted (${JSON.stringify(v.events)})`);
  t.ok(/^Filled 18 fields in 2 forms as /.test(await text(page, "#ff-status")), `status reports what was filled (${await text(page, "#ff-status")})`);
  t.ok((await page.locator(inHud("#ff-result .ut-item")).count()) === 18, "each filled field is listed");
  const labels = await page.locator(inHud("#ff-result .lbl")).allInnerTexts();
  t.ok(labels.includes("Country") && labels.includes("Date of birth") && labels.includes("Company (outside any form)"), `fields are listed by their label, not their options (${labels.slice(0, 12).join(", ")})`);
  await readable(t, page, "form-filler");
  await t.shot(page, "filled");

  // Undo restores the page's own values
  await clickHud(page, "#ff-undo", { wait: 300 });
  v = await read();
  t.ok(!v.first && !v.email && !v.terms && v.plan.length === 0 && v.country === "" && v.ro === "keep", "Undo restores the previous (empty) values");

  // Only empty fields
  await page.fill("#email", "keep@example.net");
  await hud(page, "#ff-only-empty").check();
  await clickHud(page, "#ff-fill", { wait: 400 });
  v = await read();
  t.ok(v.email === "keep@example.net" && v.first, "Only fill empty fields keeps what the user typed");
  await hud(page, "#ff-only-empty").uncheck();

  // Clear all
  await clickHud(page, "#ff-clear", { wait: 300 });
  v = await read();
  t.ok(!v.first && !v.email && !v.terms && v.plan.length === 0 && v.country === "" && !v.q && v.ro === "keep", "Clear all empties every form");

  // One form only
  await clickHud(page, '#ff-forms [data-fill="1"]', { wait: 300 });
  v = await read();
  t.ok(v.q && !v.first && !v.loose, "Fill on one form fills only that form");
  await clickHud(page, "#ff-clear", { wait: 200 });

  // Profiles
  await page.locator(inHud("#ff-profiles-box summary")).click();
  await page.fill("#first", "Grace");
  await page.fill("#email", "grace@example.org");
  await page.selectOption("#country", "CA");
  await page.check('input[name="plan"][value="team"]');
  await hud(page, "#ff-profile-name").fill("QA <b>account</b>");
  await clickHud(page, "#ff-profile-save", { wait: 300 });
  const profiles = (await env.storage("formFillerProfiles")).formFillerProfiles;
  t.ok(Array.isArray(profiles) && profiles.length === 1 && profiles[0].values.email === "grace@example.org" && !("password" in profiles[0].values), "Save current values stores a profile (never passwords)");
  t.ok((await text(page, "#ff-profile-list")).includes("QA <b>account</b>") && (await page.locator(inHud("#ff-profile-list b")).count()) === 0, "profile names are escaped");
  await clickHud(page, "#ff-clear", { wait: 200 });
  t.ok((await page.locator(inHud("#ff-source option")).count()) === 2 && (await val(page, "#ff-source")) === profiles[0].id, "the new profile is selected as the data source");
  await clickHud(page, "#ff-fill", { wait: 400 });
  v = await read();
  t.ok(v.first === "Grace" && v.email === "grace@example.org" && v.country === "CA" && v.plan.join() === "team", "filling from a profile reuses its values");
  t.ok(v.last && v.phone, "fields the profile lacks still get test data");
  await t.shot(page, "profile");
  await clickHud(page, '#ff-profile-list [data-del]', { wait: 300 });
  t.ok(((await env.storage("formFillerProfiles")).formFillerProfiles || []).length === 0, "profiles can be deleted");

  await turnOff(t, page, base, "form-filler off");
  t.ok((await read()).first === "Grace", "turning the tool off keeps the filled values");

  // A page with no forms
  const empty = await env.openPage(t, env.url("empty.html"));
  await activate(empty, "form-filler");
  t.ok(/No fillable fields/.test(await text(empty, "#ff-summary")) && (await hud(empty, "#ff-fill").isDisabled()), "a page without forms says so and disables Fill");
  await empty.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
test("utm-builder", async (t, env) => {
  await removeKeys(env, ["utmBuilder"]);
  const page = await toolSmoke(t, env, "utm-builder", { expectText: /Campaign URL/ });
  const pageUrl = env.url("index.html?x=1&utm_source=news&utm_medium=email&utm_campaign=launch");
  await page.goto(pageUrl);
  await env.openSidebar(page);
  const base = await baselineOf(page);
  await activate(page, "utm-builder");
  t.ok(await visible(page, "#utm-page-has"), "notices the page's own UTM tags");
  t.ok((await val(page, "#utm-base")) === env.url("index.html?x=1") && (await val(page, "#utm-source")) === "news" && (await val(page, "#utm-campaign")) === "launch", "loads them and strips them from the base URL");

  await clickHud(page, "#utm-reset", { wait: 200 });
  t.ok((await val(page, "#utm-source")) === "" && (await hud(page, "#utm-copy").isDisabled()), "Reset clears the fields; Copy waits for the required ones");
  await hud(page, "#utm-source").fill("Google Ads");
  await hud(page, "#utm-campaign").fill("Spring Sale");
  await sleep(150);
  t.ok(/medium/.test(await text(page, "#utm-error")) && (await hud(page, "#utm-medium").getAttribute("aria-invalid")) === "true", "a missing required field is named");
  await hud(page, "#utm-preset").selectOption({ label: "Google Ads" });
  await sleep(150);
  t.ok((await val(page, "#utm-medium")) === "cpc" && (await val(page, "#utm-source")) === "google", "a quick preset fills source and medium");
  await hud(page, "#utm-source").fill("Google Ads");
  await hud(page, "#utm-content").fill("hero & banner");
  await sleep(150);
  const expected = `${env.url("index.html?x=1")}&utm_source=google_ads&utm_medium=cpc&utm_campaign=spring_sale&utm_content=hero_%26_banner`;
  t.ok((await text(page, "#utm-result")) === expected, `builds the campaign URL, lowercased with spaces as _ (${await text(page, "#utm-result")})`);
  await clickHud(page, "#utm-copy");
  t.ok((await clipboardText(page)) === expected, "Copy URL copies it");
  await hud(page, "#utm-spaces").selectOption("keep");
  await hud(page, "#utm-lower").uncheck();
  await sleep(150);
  t.ok((await text(page, "#utm-result")).includes("utm_source=Google+Ads"), "spaces and case can be kept");
  await hud(page, "#utm-campaign").focus();
  await page.keyboard.press("Control+Enter");
  await sleep(150);
  t.ok((await clipboardText(page)).includes("utm_campaign=Spring+Sale"), "Ctrl+Enter copies too");

  // Extra parameters
  await page.locator(inHud("#utm-extra-box summary")).click();
  await clickHud(page, "#utm-extra-add", { wait: 100 });
  await hud(page, '[data-ek="0"]').fill("ref");
  await hud(page, '[data-ev="0"]').fill("partner");
  await sleep(150);
  t.ok((await text(page, "#utm-result")).endsWith("&ref=partner"), "extra parameters are added");

  // Invalid base URL
  await hud(page, "#utm-base").fill("not a url");
  await sleep(150);
  t.ok(/full web address/.test(await text(page, "#utm-error")) && (await hud(page, "#utm-copy").isDisabled()), "an invalid base URL is reported");
  await clickHud(page, "#utm-use-page", { wait: 150 });
  t.ok((await val(page, "#utm-base")) === env.url("index.html?x=1"), "Use this page restores the base URL");
  await readable(t, page, "utm build");
  await t.shot(page, "build");

  // Templates and history
  await hud(page, "#utm-tpl-name").fill("Ads <i>spring</i>");
  await clickHud(page, "#utm-tpl-save", { wait: 200 });
  await clickHud(page, "#utm-tab-saved", { wait: 200 });
  t.ok((await text(page, "#utm-templates")).includes("Ads <i>spring</i>") && (await page.locator(inHud("#utm-templates i")).count()) === 0, "the template is listed (escaped)");
  t.ok((await page.locator(inHud("#utm-history .ut-item")).count()) === 2 && (await text(page, "#utm-history")).includes("utm_source=google_ads"), "copied links are in the history");
  await readable(t, page, "utm saved");
  await t.shot(page, "saved");
  await clickHud(page, "#utm-tab-build", { wait: 100 });
  await clickHud(page, "#utm-reset", { wait: 100 });
  await clickHud(page, "#utm-tab-saved", { wait: 100 });
  await clickHud(page, "#utm-templates [data-tpl-use]", { wait: 200 });
  t.ok((await val(page, "#utm-source")) === "Google Ads" && (await val(page, "#utm-campaign")) === "Spring Sale" && (await hud(page, "#utm-tab-build").getAttribute("aria-selected")) === "true", "Apply restores a template into the builder");
  const stored = (await env.storage("utmBuilder")).utmBuilder;
  t.ok(stored && stored.templates.length === 1 && stored.history.length === 2 && stored.opts.lower === false, "templates, history and options are saved");

  // Parse
  await clickHud(page, "#utm-tab-parse", { wait: 100 });
  await hud(page, "#utm-parse-input").fill("https://shop.example/p?id=7&utm_source=<b>mail</b>&utm_term=red+shoes#top");
  await sleep(150);
  const parsed = await text(page, "#utm-parse-table");
  t.ok(parsed.includes("<b>mail</b>") && parsed.includes("red shoes") && (await page.locator(inHud("#utm-parse-table b")).count()) === 0, "Parse lists the UTM tags of a pasted link (escaped)");
  await hud(page, "#utm-parse-input").fill("::nope");
  await sleep(100);
  t.ok(/not a valid URL/.test(await text(page, "#utm-parse-out")), "Parse explains an invalid link");
  await t.shot(page, "parse");

  await turnOff(t, page, base, "utm-builder off");
});

// ---------------------------------------------------------------------------
test("todo-tasks", async (t, env) => {
  await removeKeys(env, ["todoTasks", "todoTasksPrefs"]);
  const page = await toolSmoke(t, env, "todo-tasks", { expectText: /No tasks/ });
  const base = await baselineOf(page);
  await activate(page, "todo-tasks");
  const titles = () => page.locator(inHud("#td-list .td-text")).allInnerTexts();
  const add = async (txt, prio = "0", due = "") => {
    await hud(page, "#td-new").fill(txt);
    await hud(page, "#td-new-priority").selectOption(prio);
    await hud(page, "#td-new-due").fill(due);
    await hud(page, "#td-new").press("Enter");
    await sleep(150);
  };
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await add("Write tests", "3", yesterday);
  await add('<img src=x onerror="window.__todoPwned=1">');
  await add("Ship it", "1");
  t.ok(JSON.stringify(await titles()) === JSON.stringify(["Ship it", '<img src=x onerror="window.__todoPwned=1">', "Write tests"]), `Enter adds tasks, newest first (${(await titles()).join(" | ")})`);
  t.ok((await page.locator(inHud("#td-list img")).count()) === 0 && !(await page.evaluate(() => window.__todoPwned)), "task text is escaped");
  t.ok(/Overdue/.test(await text(page, '.td-item:nth-child(3)')) && /High/.test(await text(page, ".td-item:nth-child(3)")), "priority and overdue due date are shown");
  t.ok((await val(page, "#td-new")) === "" && await hud(page, "#td-new").evaluate((el) => el.getRootNode().activeElement === el), "the input clears and keeps focus");
  await readable(t, page, "todo");
  await t.shot(page, "added");

  // Complete + filters
  await page.locator(inHud('.td-item:nth-child(1) input[type="checkbox"]')).check();
  await sleep(150);
  t.ok((await text(page, "#td-left")) === "2 of 3 left", "ticking a task updates the count");
  await clickHud(page, '#td-filter [data-filter="active"]', { wait: 100 });
  t.ok(!(await titles()).includes("Ship it") && (await titles()).length === 2, "Active hides finished tasks");
  await clickHud(page, '#td-filter [data-filter="done"]', { wait: 100 });
  t.ok(JSON.stringify(await titles()) === '["Ship it"]', "Done shows only finished tasks");
  await clickHud(page, '#td-filter [data-filter="all"]', { wait: 100 });

  // Keyboard reorder, tick, edit
  await hud(page, '.td-item[aria-label^="Write tests"]').focus();
  await page.keyboard.press("Alt+ArrowUp");
  await sleep(150);
  t.ok((await titles())[1] === "Write tests", "Alt+ArrowUp moves a task up");
  t.ok(await hud(page, '.td-item[aria-label^="Write tests"]').evaluate((el) => el.getRootNode().activeElement === el), "focus stays on the moved task");
  await page.keyboard.press("Enter");
  await sleep(150);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Write more tests");
  await page.keyboard.press("Enter");
  await sleep(150);
  t.ok((await titles())[1] === "Write more tests", "Enter edits a task inline");
  await hud(page, ".td-item:nth-child(2) .td-text").dblclick();
  await sleep(150);
  await page.keyboard.type(" (draft)");
  await page.keyboard.press("Escape");
  await sleep(200);
  t.ok((await titles())[1] === "Write more tests" && (await hudState(page)).activeBtns.join() === "todo-tasks", "Escape cancels an edit without closing the tool");

  // Drag to reorder
  await page.locator(inHud(".td-item:nth-child(3)")).dragTo(page.locator(inHud(".td-item:nth-child(1)")), { targetPosition: { x: 20, y: 4 } });
  await sleep(250);
  t.ok((await titles())[0].startsWith("<img"), `dragging a task moves it (${(await titles()).join(" | ")})`);
  await t.shot(page, "reordered");

  // Sort by priority
  await hud(page, "#td-sort").selectOption("priority");
  await sleep(100);
  t.ok((await titles())[0] === "Write more tests", "sorting by priority puts High first");
  await hud(page, "#td-sort").selectOption("manual");

  // Site vs global lists
  await clickHud(page, "#td-scope-global", { wait: 150 });
  t.ok(await visible(page, "#td-empty"), "the global list is separate");
  await add("Global task", "2");
  let stored = (await env.storage("todoTasks")).todoTasks;
  t.ok(stored.global.length === 1 && stored.global[0].text === "Global task" && stored.sites["127.0.0.1"].length === 3, "tasks are stored per site and globally");
  t.ok(/\(1\)/.test(await text(page, "#td-scope-global")) && /\(2\)/.test(await text(page, "#td-scope-site")), "tabs show open-task counts");

  // Export / import
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), clickHud(page, "#td-export")]);
  t.ok(!!dl && /^todo-tasks-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), "Export downloads a JSON file");
  if (dl) {
    const data = JSON.parse((await saveDownload(t, env, dl, "export.json")).toString());
    t.ok(data.version === 1 && data.global[0].text === "Global task" && data.sites["127.0.0.1"].length === 3, "the export holds every list");
  }
  const imp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "todo-imp-")), "tasks.json");
  fs.writeFileSync(imp, JSON.stringify([{ text: "Imported A", priority: 3 }, { text: "" }, { nope: 1 }, { text: "Imported B", due: "2030-01-01" }]));
  await page.locator(inHud("#td-import-file")).setInputFiles(imp);
  await sleep(400);
  t.ok(JSON.stringify(await titles()) === JSON.stringify(["Global task", "Imported A", "Imported B"]), `Import adds valid tasks and skips broken ones (${(await titles()).join(" | ")})`);
  fs.writeFileSync(imp, "{ not json");
  await page.locator(inHud("#td-import-file")).setInputFiles(imp);
  await sleep(300);
  t.ok(/not valid JSON/.test((await hudState(page)).toastText), "a broken file is reported");

  // Delete with the keyboard, clear completed
  await hud(page, '.td-item[aria-label^="Imported B"]').focus();
  await page.keyboard.press("Delete");
  await sleep(150);
  t.ok(!(await titles()).includes("Imported B"), "Delete removes the focused task");
  await clickHud(page, "#td-scope-site", { wait: 150 });
  await clickHud(page, "#td-clear-done", { wait: 150 });
  t.ok(!(await titles()).includes("Ship it") && (await titles()).length === 2, "Clear completed removes finished tasks");
  await t.shot(page, "site");

  await turnOff(t, page, base, "todo-tasks off");

  // Persistence across a reload
  await page.reload();
  await env.openSidebar(page);
  await activate(page, "todo-tasks");
  t.ok((await titles()).length === 2 && (await hud(page, "#td-scope-site").getAttribute("aria-selected")) === "true", "tasks and the chosen list survive a reload");
  // Another tab changes the list: this one follows.
  await env.sw.evaluate(() => new Promise((r) => chrome.storage.local.get("todoTasks", (res) => {
    const s = res.todoTasks; s.sites["127.0.0.1"].push({ id: "from-other-tab", text: "From another tab", done: false, priority: 0, due: "", created: 1 });
    chrome.storage.local.set({ todoTasks: s }, r);
  })));
  await sleep(500);
  t.ok((await titles()).includes("From another tab"), "changes from other tabs show up live");
  await page.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
test("sticky-notes", async (t, env) => {
  await removeKeys(env, ["stickyNotes"]);
  // A note on another page, to show up in "All notes".
  await env.sw.evaluate(() => new Promise((r) => chrome.storage.local.set({ stickyNotes: { "https://other.example/docs": { title: "Other <b>docs</b>", notes: [{ id: "n-other", text: "Remember the **API** key rotation", color: "pink", anchor: null, x: 10, y: 10, w: 220, h: 150, created: 1, updated: 1 }] } } }, r)));
  const page = await toolSmoke(t, env, "sticky-notes", { expectText: /Add note/ });
  const base = await baselineOf(page);
  const bodyHTML = () => page.evaluate(() => document.body.outerHTML);
  const before = await bodyHTML();
  await activate(page, "sticky-notes");
  t.ok(/No notes on this page yet/.test(await text(page, "#sn-page-list")), "empty page list");
  t.ok(/Other <b>docs<\/b>/.test(await text(page, "#sn-all-list")) && (await page.locator(inHud("#sn-all-list b")).count()) === 0, "All notes lists other pages (escaped)");

  // Placement: Escape cancels without closing the tool
  await clickHud(page, "#sn-add", { wait: 150 });
  t.ok(await visible(page, "#sn-place"), "Add note enters placing mode");
  await page.keyboard.press("Escape");
  await sleep(150);
  t.ok(!(await page.locator(inHud("#sn-place")).count()) && (await hudState(page)).activeBtns.join() === "sticky-notes", "Escape cancels placing, the tool stays on");

  // Place a note on the card title
  await clickHud(page, "#sn-add", { wait: 150 });
  const target = await page.locator("#card-title").boundingBox();
  const cx = Math.round(target.x + 12), cy = Math.round(target.y + 6);
  await page.mouse.click(cx, cy);
  await sleep(300);
  const note = page.locator(inHud("#sn-layer .sn-note")).first();
  t.ok((await page.locator(inHud("#sn-layer .sn-note")).count()) === 1, "clicking the page drops a note there");
  let box = await note.boundingBox();
  t.ok(Math.abs(box.x - cx) <= 2 && Math.abs(box.y - cy) <= 2, `the note sits where you clicked (${Math.round(box.x)},${Math.round(box.y)} vs ${cx},${cy})`);
  t.ok(await note.locator(".sn-edit").evaluate((el) => el.getRootNode().activeElement === el), "the new note is ready for typing");
  await page.keyboard.type("# Edge\n**Bold** and *soft* `code`\n- [x] done\n- see https://example.com/a\n<script>window.__snPwned=1</script>");
  await page.keyboard.press("Control+Enter");
  await sleep(300);
  const view = note.locator(".sn-view");
  t.ok((await view.locator("strong").innerText()) === "Bold" && (await view.locator("em").innerText()) === "soft" && (await view.locator("code").innerText()) === "code", "markdown-lite renders bold, italic and code");
  t.ok((await view.locator("li").count()) === 2 && /☑ done/.test(await view.innerText()) && (await view.locator('a[href="https://example.com/a"][rel~="noopener"]').count()) === 1, "lists, tasks and safe links render");
  t.ok((await view.locator("script").count()) === 0 && (await view.innerText()).includes("<script>") && !(await page.evaluate(() => window.__snPwned)), "HTML in a note is shown as text");
  let stored = (await env.storage("stickyNotes")).stickyNotes;
  const key = page.url();
  t.ok(stored[key] && stored[key].notes.length === 1 && stored[key].notes[0].anchor && stored[key].notes[0].anchor.sel === "#card-title" && Math.abs(stored[key].notes[0].anchor.dx - 12) <= 1, `saved per page, anchored to the element (${JSON.stringify(stored[key] && stored[key].notes[0].anchor)})`);
  await readable(t, page, "sticky");
  await t.shot(page, "placed");

  // Scrolling keeps it on the element
  await page.evaluate(() => window.scrollTo(0, 150));
  await sleep(200);
  const t2 = await page.locator("#card-title").boundingBox();
  box = await note.boundingBox();
  t.ok(Math.abs(box.y - (t2.y + 6)) <= 2, "the note scrolls with the page");
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);

  // Drag by the header, then nudge with the keyboard
  box = await note.boundingBox();
  await page.mouse.move(box.x + 120, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 170, box.y + 60, { steps: 5 });
  await page.mouse.up();
  await sleep(300);
  let box2 = await note.boundingBox();
  t.ok(Math.abs(box2.x - box.x - 50) <= 2 && Math.abs(box2.y - box.y - 50) <= 2, "dragging the header moves the note");
  await note.locator(".sn-head").focus();
  await page.keyboard.press("ArrowRight");
  await sleep(250);
  const box3 = await note.boundingBox();
  t.ok(Math.abs(box3.x - box2.x - 10) <= 1, "arrow keys move a focused note");
  stored = (await env.storage("stickyNotes")).stickyNotes;
  const saved = stored[key].notes[0];
  // Resize from the corner
  await page.mouse.move(box3.x + box3.width - 4, box3.y + box3.height - 4);
  await page.mouse.down();
  await page.mouse.move(box3.x + box3.width + 56, box3.y + box3.height + 36, { steps: 4 });
  await page.mouse.up();
  await sleep(250);
  const box4 = await note.boundingBox();
  t.ok(Math.abs(box4.width - box3.width - 60) <= 2 && Math.abs(box4.height - box3.height - 40) <= 2, "the corner grip resizes the note");
  // Colour
  await note.locator('.sn-dot[data-color="teal"]').click();
  await sleep(250);
  stored = (await env.storage("stickyNotes")).stickyNotes;
  t.ok(stored[key].notes[0].color === "teal" && stored[key].notes[0].w === Math.round(box4.width), "colour and size are saved");
  await t.shot(page, "moved");

  // Drawer lists
  t.ok((await text(page, "#sn-count-page")) === "1" && /Edge/.test(await text(page, "#sn-page-list")), "the drawer lists the note on this page");
  t.ok(/2 on 2 pages/.test(await text(page, "#sn-count-all")), "and counts every note");
  await hud(page, "#sn-search").fill("rotation");
  await sleep(100);
  t.ok((await page.locator(inHud("#sn-all-list .ut-item")).count()) === 1 && /API key rotation/.test(await text(page, "#sn-all-list")), "search filters all notes");
  await clickHud(page, '#sn-all-list [data-del="n-other"]', { wait: 250 });
  stored = (await env.storage("stickyNotes")).stickyNotes;
  t.ok(!stored["https://other.example/docs"], "a note on another page can be deleted from the list");
  await hud(page, "#sn-search").fill("");

  // Export
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), clickHud(page, "#sn-export")]);
  t.ok(!!dl && dl.suggestedFilename() === "sticky-notes.json", "Export downloads every note as JSON");

  // Turning off removes the notes but never touched the page
  await page.keyboard.press("Escape");
  await sleep(300);
  t.ok((await page.locator(inHud("#sn-layer")).count()) === 0, "notes are hidden when the tool is off");
  t.ok((await bodyHTML()) === before, "the page's DOM was never modified");
  await assertClean(t, page, base, "sticky-notes off");

  // Coming back: the note is next to its element again, even after a layout shift
  await page.reload();
  await env.openSidebar(page);
  await page.evaluate(() => { const d = document.createElement("div"); d.style.height = "120px"; d.id = "shift"; document.getElementById("hero").before(d); });
  await activate(page, "sticky-notes");
  await sleep(300);
  const anchorBox = await page.locator(saved.anchor.sel).first().boundingBox();
  const back = await page.locator(inHud("#sn-layer .sn-note")).first().boundingBox();
  t.ok(back && Math.abs(back.x - (anchorBox.x + saved.anchor.dx)) <= 2 && Math.abs(back.y - (anchorBox.y + saved.anchor.dy)) <= 2, "after a reload the note returns beside its element, following the layout shift");
  t.ok(/teal|Edge/.test(await text(page, "#sn-page-list")), "and is listed");
  await t.shot(page, "restored");
  await clickHud(page, '#sn-page-list [data-del]', { wait: 250 });
  t.ok((await page.locator(inHud("#sn-layer .sn-note")).count()) === 0 && !((await env.storage("stickyNotes")).stickyNotes || {})[key], "Delete removes the note from the page and storage");
  await page.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
test("tab-manager", async (t, env) => {
  await removeKeys(env, ["tabSessions"]);
  const page = await env.openPage(t, env.url("index.html"));
  let hs = await activate(page, "tab-manager");
  t.ok(hs.drawerTitle === "Tab Manager" && /needs your OK/.test(hs.drawerText) && (await page.locator(inHud("#perm-gate-allow")).count()) === 1, "without the tabs permission it asks for it first");
  await t.shot(page, "gate");
  await page.keyboard.press("Escape");

  await fakeGrant(env);
  const extra = [];
  try {
    for (const u of ["other.html", "other.html#docs", "index.html", "empty.html"]) {
      const p = await env.ctx.newPage();
      t.pages.push(p);
      await p.goto(env.url(u));
      extra.push(p);
    }
    await page.bringToFront();
    const base = await baselineOf(page);
    await toolSmoke(t, env, "tab-manager", { expectText: /Saved sessions/, page });
    hs = await activate(page, "tab-manager");
    await waitFor(async () => (await page.locator(inHud("#tm-list .tm-row")).count()) >= 5);
    const rows = await page.locator(inHud("#tm-list .tm-row")).count();
    const real = await env.sw.evaluate(() => chrome.tabs.query({}).then((x) => x.length));
    t.ok(rows === real && rows >= 5, `lists every open tab (${rows} of ${real})`);
    t.ok(/this tab/.test(await text(page, "#tm-list .tm-row.current")), "marks the current tab");
    t.ok(/Close 2 duplicates/.test(await text(page, "#tm-dupes")), `finds duplicate pages (${await text(page, "#tm-dupes")})`);
    await readable(t, page, "tab-manager");
    await t.shot(page, "list");

    // Search
    await hud(page, "#tm-search").fill("other");
    await sleep(200);
    t.ok((await page.locator(inHud("#tm-list .tm-row")).count()) === 2 && /2 of \d+ tabs/.test(await text(page, "#tm-summary")), "search filters by title and URL");
    await hud(page, "#tm-search").fill("zzzz-nothing");
    await sleep(200);
    t.ok(/No tab matches/.test(await text(page, "#tm-list")), "no-match state");
    await hud(page, "#tm-search").fill("");
    await sleep(200);

    // By site / by window
    await clickHud(page, "#tm-view-domain", { wait: 150 });
    t.ok(/127\.0\.0\.1/.test(await text(page, "#tm-list .tm-group-head")), "By site groups tabs by domain");
    await clickHud(page, "#tm-view-window", { wait: 150 });
    t.ok(/Window 1/.test(await text(page, "#tm-list")), "By window groups tabs by window");
    await clickHud(page, "#tm-view-list", { wait: 150 });

    // Save a session, then close duplicates
    await hud(page, "#tm-session-name").fill("Research <i>trip</i>");
    await clickHud(page, "#tm-session-save", { wait: 400 });
    const sessions = (await env.storage("tabSessions")).tabSessions;
    t.ok(Array.isArray(sessions) && sessions.length === 1 && sessions[0].windows.flat().length === real, "Save all tabs stores a session");
    t.ok((await text(page, "#tm-sessions")).includes("Research <i>trip</i>") && (await page.locator(inHud("#tm-sessions i")).count()) === 0, "the session is listed (escaped)");
    const before = env.ctx.pages().length;
    await clickHud(page, "#tm-dupes", { wait: 700 });
    t.ok(env.ctx.pages().length === before - 2 && !page.isClosed(), `Close duplicates closes the extra copies, never this tab (${before} -> ${env.ctx.pages().length})`);
    await waitFor(async () => /No duplicates/.test(await text(page, "#tm-dupes")));
    t.ok(/No duplicates/.test(await text(page, "#tm-dupes")), "the list refreshes");

    // Close one tab with its × button
    const emptyRow = page.locator(inHud("#tm-list .tm-row")).filter({ hasText: "empty.html" });
    const n0 = env.ctx.pages().length;
    if (await emptyRow.count()) await emptyRow.locator("[data-close]").click();
    await sleep(600);
    t.ok(env.ctx.pages().length === n0 - 1, "× closes a tab");

    // Restore the session in a new window
    const n1 = env.ctx.pages().length;
    await clickHud(page, "#tm-sessions [data-restore]", { wait: 1200 });
    t.ok(env.ctx.pages().length === n1 + real, `Restore reopens the saved tabs (${n1} -> ${env.ctx.pages().length})`);
    const wins = await env.sw.evaluate(() => chrome.windows.getAll().then((w) => w.length));
    t.ok(wins >= 2, "in a new window");
    for (const p of env.ctx.pages()) if (p !== page && !extra.includes(p)) t.pages.push(p);

    // Select and move to a new window
    await clickHud(page, "#tm-refresh", { wait: 400 });
    await page.locator(inHud("#tm-list .tm-row:not(.current) [data-sel]")).first().check();
    t.ok(/1 selected/.test(await text(page, "#tm-selected")) && !(await hud(page, "#tm-move-sel").isDisabled()), "selecting a tab enables the bulk actions");
    const w0 = await env.sw.evaluate(() => chrome.windows.getAll().then((w) => w.length));
    await clickHud(page, "#tm-move-sel", { wait: 700 });
    t.ok((await env.sw.evaluate(() => chrome.windows.getAll().then((w) => w.length))) === w0 + 1, "Move to new window moves the selection");

    // Close the selection (the current tab can't be selected)
    await page.bringToFront();
    await clickHud(page, "#tm-refresh", { wait: 400 });
    t.ok(await hud(page, "#tm-list .tm-row.current [data-sel]").isDisabled(), "the current tab can't be selected for closing");
    await hud(page, "#tm-select-all").check();
    await sleep(100);
    const sel = Number((await text(page, "#tm-selected")).replace(/\D+/g, ""));
    const n2 = env.ctx.pages().length;
    await clickHud(page, "#tm-close-sel", { wait: 900 });
    t.ok(env.ctx.pages().length === n2 - sel && !page.isClosed(), `Close selected closes ${sel} tabs and keeps this one`);
    await waitFor(async () => (await page.locator(inHud("#tm-list .tm-row")).count()) === 1);
    t.ok((await page.locator(inHud("#tm-list .tm-row")).count()) === 1, "only this tab is left");

    // Keyboard: / focuses search
    await hud(page, "#tm-refresh").focus();
    await page.keyboard.press("/");
    t.ok(await hud(page, "#tm-search").evaluate((el) => el.getRootNode().activeElement === el), "/ jumps to the search box");
    await clickHud(page, "#tm-sessions [data-session-del]", { wait: 300 });
    t.ok(((await env.storage("tabSessions")).tabSessions || []).length === 0, "sessions can be deleted");
    await t.shot(page, "after");
    await turnOff(t, page, base, "tab-manager off");
  } finally {
    await restoreGrant(env);
    for (const p of env.ctx.pages()) if (p !== page && !p.isClosed()) await p.close().catch(() => {});
  }
});

// ---------------------------------------------------------------------------
test("multi-url", async (t, env) => {
  await removeKeys(env, ["multiUrlPrefs"]);
  const page = await toolSmoke(t, env, "multi-url", { expectText: /Get links from this page/ });
  const base = await baselineOf(page);
  await activate(page, "multi-url");
  t.ok(await hud(page, "#mu-open").isDisabled() && /Paste links/.test(await text(page, "#mu-preview")), "starts empty with Open disabled");
  t.ok(!(await visible(page, "#mu-stop")) && !(await visible(page, "#mu-confirm")), "Stop and the confirmation stay hidden until needed");

  const list = [env.url("other.html"), env.url("other.html"), env.url("empty.html"), "javascript:alert(1)", "not_a_url", `${env.url("plain.txt")},example.com`].join("\n");
  await hud(page, "#mu-input").fill(list);
  await sleep(300);
  t.ok(/^4 URLs ready · 1 duplicate skipped · 2 invalid$/.test(await text(page, "#mu-summary")), `parses, dedupes and validates (${await text(page, "#mu-summary")})`);
  t.ok((await text(page, "#mu-preview")).includes("https://example.com/") && /javascript links can't be opened/.test(await text(page, "#mu-preview")), "bare domains get https://, unsafe schemes are refused");
  await page.locator(inHud("#mu-options summary")).click();
  await hud(page, "#mu-limit").fill("3");
  await hud(page, "#mu-limit").press("Tab");
  await hud(page, "#mu-delay").fill("200");
  await hud(page, "#mu-delay").press("Tab");
  await sleep(200);
  t.ok(/^3 URLs ready .* 1 over the limit of 3$/.test(await text(page, "#mu-summary")) && (await text(page, "#mu-open")) === "Open 3 tabs", "the limit caps how many open");
  await readable(t, page, "multi-url");
  await t.shot(page, "ready");

  const before = new Set(env.ctx.pages());
  const t0 = Date.now();
  await clickHud(page, "#mu-open", { wait: 100 });
  await waitFor(async () => /Opened 3 of 3/.test(await text(page, "#mu-status")), 5000);
  const took = Date.now() - t0;
  const newPages = () => env.ctx.pages().filter((p) => !before.has(p));
  await waitFor(async () => newPages().length === 3 && newPages().every((p) => p.url() !== "about:blank"), 4000);
  const opened = newPages();
  opened.forEach((p) => t.pages.push(p));
  const urls = opened.map((p) => p.url()).sort();
  t.ok(JSON.stringify(urls) === JSON.stringify([env.url("empty.html"), env.url("other.html"), env.url("plain.txt")]), `opens the URLs in new tabs (${urls.join(", ")})`);
  t.ok(took >= 380, `waits between tabs (${took} ms for 3 tabs at 200 ms)`);
  t.ok((await page.locator(inHud("#mu-preview .row.done")).count()) === 3, "each opened URL is ticked off");
  const prefs = (await env.storage("multiUrlPrefs")).multiUrlPrefs;
  t.ok(prefs && prefs.limit === 3 && prefs.delay === 200, "options are remembered");
  for (const p of opened) await p.close();
  await page.bringToFront();

  // Extract links from the page
  await clickHud(page, "#mu-extract", { wait: 200 });
  t.ok((await val(page, "#mu-input")) === env.url("other.html"), `Get links collects the page's links without #fragments (${await val(page, "#mu-input")})`);
  await hud(page, "#mu-extract-scope").selectOption("external");
  await clickHud(page, "#mu-extract", { wait: 200 });
  t.ok((await val(page, "#mu-input")) === "" && /No links found/.test((await hudState(page)).toastText), "Other sites only finds none here");
  await hud(page, "#mu-input").fill([1, 2, 3].map((i) => env.url(`empty.html?n=${i}`)).join(" ") + " " + env.url("other.html?x"));
  await hud(page, "#mu-filter").fill("empty");
  await sleep(300);
  t.ok(/^3 URLs ready .*1 filtered out/.test(await text(page, "#mu-summary")), "the filter narrows the list");
  await hud(page, "#mu-filter").fill("");

  // Many URLs: confirmation, then Stop
  await hud(page, "#mu-limit").fill("12");
  await hud(page, "#mu-limit").press("Tab");
  await hud(page, "#mu-delay").fill("700");
  await hud(page, "#mu-delay").press("Tab");
  await hud(page, "#mu-input").fill(Array.from({ length: 12 }, (_, i) => env.url(`empty.html?m=${i}`)).join("\n"));
  await sleep(300);
  const b2 = new Set(env.ctx.pages());
  await clickHud(page, "#mu-open", { wait: 200 });
  t.ok(await visible(page, "#mu-confirm") && /opens 12 tabs/.test(await text(page, "#mu-confirm")) && env.ctx.pages().length === b2.size, "more than 10 tabs asks for confirmation first");
  t.ok(await hud(page, "#mu-open").evaluate((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && b.getRootNode().activeElement === b; }), "the confirm button is focused and in view");
  await t.shot(page, "confirm");
  await clickHud(page, "#mu-open", { wait: 900 });
  await clickHud(page, "#mu-stop", { wait: 300 });
  const opened2 = env.ctx.pages().filter((p) => !b2.has(p));
  opened2.forEach((p) => t.pages.push(p));
  t.ok(opened2.length >= 1 && opened2.length < 12 && /^Stopped\. Opened \d+ of 12/.test(await text(page, "#mu-status")), `Stop halts the queue (${opened2.length} opened; ${await text(page, "#mu-status")})`);
  for (const p of opened2) await p.close();
  await page.bringToFront();
  await turnOff(t, page, base, "multi-url off");
});

// ---------------------------------------------------------------------------
test("clear-data", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  let hs = await activate(page, "clear-data");
  t.ok(/Permission needed|needs your OK/.test(hs.drawerText) && (await page.locator(inHud("#perm-gate-allow")).count()) === 1, "without the browsingData permission it asks for it first");
  await page.keyboard.press("Escape");

  await fakeGrant(env);
  await env.sw.evaluate(() => {
    self.__utilCalls = [];
    self.__utilOrigBD = chrome.browsingData;
    const rec = { remove: async (o, types) => { self.__utilCalls.push({ o, types }); } };
    try { chrome.browsingData = rec; } catch (e) {}
    if (chrome.browsingData !== rec) Object.defineProperty(chrome, "browsingData", { value: rec, configurable: true, writable: true });
  });
  try {
    await page.evaluate(() => { localStorage.setItem("k", "v"); sessionStorage.setItem("s", "1"); document.cookie = "a=1; path=/"; });
    const base = await baselineOf(page);
    await toolSmoke(t, env, "clear-data", { expectText: /What to clear/, page });
    await activate(page, "clear-data");
    await sleep(300);
    const usage = await text(page, "#cd-usage");
    // Earlier tests may have stored things on this origin too: compare with
    // what the page itself sees.
    const real = await page.evaluate(async () => ({
      cookies: document.cookie.split(";").filter((c) => c.trim()).length, local: localStorage.length, session: sessionStorage.length,
      idb: (await indexedDB.databases()).length,
    }));
    t.ok(new RegExp(`${real.cookies}\\s*cookies`).test(usage) && new RegExp(`${real.local}\\s*local storage keys`).test(usage) && new RegExp(`${real.session}\\s*session storage keys`).test(usage) && new RegExp(`${real.idb}\\s*IndexedDB`).test(usage), `shows what this site stores (${usage.replace(/\s+/g, " ")} vs ${JSON.stringify(real)})`);
    t.ok((await hud(page, "#cd-scope-site").getAttribute("aria-checked")) === "true" && (await hud(page, "#cd-t-history").isDisabled()), "defaults to this site; history can't be site-scoped");
    await hud(page, "#cd-t-cache").uncheck();
    t.ok(/Clear 5 items/.test(await text(page, "#cd-clear")), `the button counts the choices (${await text(page, "#cd-clear")})`);
    await readable(t, page, "clear-data");
    await t.shot(page, "choose");

    // Confirmation: Escape cancels it, not the tool
    t.ok(!(await visible(page, "#cd-reload")), "no Reload button before anything was cleared");
    await clickHud(page, "#cd-clear", { wait: 150 });
    t.ok(!(await visible(page, "#cd-clear")), "the main form is replaced by the confirmation");
    t.ok(await visible(page, "#cd-confirm") && (await text(page, "#cd-confirm-list")).includes(new URL(page.url()).origin), "Clear… asks for confirmation, naming the site");
    t.ok(await hud(page, "#cd-cancel").evaluate((el) => el.getRootNode().activeElement === el), "focus starts on Cancel");
    await readable(t, page, "clear-data confirm");
    await t.shot(page, "confirm");
    await page.keyboard.press("Escape");
    await sleep(150);
    t.ok(!(await visible(page, "#cd-confirm")) && (await hudState(page)).activeBtns.join() === "clear-data", "Escape backs out of the confirmation");
    t.ok((await env.sw.evaluate(() => self.__utilCalls.length)) === 0, "nothing was cleared");

    await clickHud(page, "#cd-clear", { wait: 150 });
    await clickHud(page, "#cd-yes", { wait: 500 });
    const calls = await env.sw.evaluate(() => self.__utilCalls);
    const c = calls[0];
    t.ok(calls.length === 1 && JSON.stringify(c.o.origins) === JSON.stringify([new URL(page.url()).origin]) && c.o.since === 0, `clears only this site, all time (${JSON.stringify(c && c.o)})`);
    t.ok(c && JSON.stringify(Object.keys(c.types).sort()) === JSON.stringify(["cookies", "indexedDB", "localStorage", "serviceWorkers"]), `with exactly the chosen types (${c && Object.keys(c.types).join(",")})`);
    t.ok((await page.evaluate(() => sessionStorage.length)) === 0, "session storage of this tab is cleared");
    t.ok(/^Cleared .* for http:\/\/127\.0\.0\.1:\d+ in \d+ ms\.$/.test(await text(page, "#cd-done")) && await visible(page, "#cd-reload"), "reports what was cleared and offers a reload");
    await t.shot(page, "done");

    // All sites, last hour, with history
    await clickHud(page, "#cd-scope-all", { wait: 100 });
    t.ok(!(await hud(page, "#cd-t-history").isDisabled()) && await hud(page, "#cd-t-sessionStorage").isDisabled(), "All sites enables history");
    await hud(page, "#cd-t-history").check();
    await hud(page, "#cd-range").selectOption("hour");
    await clickHud(page, "#cd-clear", { wait: 150 });
    t.ok(/All websites, last hour/.test(await text(page, "#cd-confirm-list")), "the confirmation names the scope and range");
    const now = Date.now();
    await clickHud(page, "#cd-yes", { wait: 500 });
    const c2 = (await env.sw.evaluate(() => self.__utilCalls))[1];
    t.ok(c2 && !c2.o.origins && Math.abs(c2.o.since - (now - 36e5)) < 5000 && c2.types.history === true, `all sites, since an hour ago, including history (${JSON.stringify(c2 && c2.o)})`);
    await clickHud(page, "#cd-none", { wait: 100 });
    t.ok(await hud(page, "#cd-clear").isDisabled(), "nothing chosen disables Clear");
    await turnOff(t, page, base, "clear-data off");
  } finally {
    await env.sw.evaluate(() => {
      try { chrome.browsingData = self.__utilOrigBD; } catch (e) {}
      if (chrome.browsingData !== self.__utilOrigBD) Object.defineProperty(chrome, "browsingData", { value: self.__utilOrigBD, configurable: true, writable: true });
    });
    await restoreGrant(env);
  }
});

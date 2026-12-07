// Creates admin/access.json: the GitHub key, encrypted with the owner's admin code.
// Usage:
//   node tools/setup-admin.mjs <github-owner> <repo-name> <branch> <github-token> "<admin code>"
// Only someone who knows the admin code can decrypt the key in the browser.
import { webcrypto as crypto } from "node:crypto";
import { writeFileSync } from "node:fs";

const [owner, name, branch, token, code] = process.argv.slice(2);
if (!owner || !name || !branch || !token || !code) {
  console.error('Usage: node tools/setup-admin.mjs <owner> <repo> <branch> <token> "<admin code>"');
  process.exit(1);
}
if (code.length < 10) { console.error("Admin code must be at least 10 characters."); process.exit(1); }

const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const iterations = 600000;
const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base,
  { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify({ token }))));

const out = { version: 1, repo: { owner, name, branch }, iterations, salt: b64(salt), iv: b64(iv), data: b64(data) };
writeFileSync(new URL("../admin/access.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log("Wrote admin/access.json");

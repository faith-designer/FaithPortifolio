/* Owner editing mode.
   - No accounts: the owner unlocks with a secret code.
   - The code decrypts a GitHub access token stored (encrypted) in admin/access.json.
   - Edits are published by committing content.json and images back to the GitHub repo,
     and GitHub Pages rebuilds the public site automatically. */
(function () {
  const P = window.Portfolio;
  const { esc } = P;
  const BASE = "..";
  let access = null;      // contents of admin/access.json
  let token = null;       // decrypted GitHub token, kept in memory only
  let repo = null;        // { owner, name, branch }
  const pending = {};     // path -> data URL for images not yet published
  const shown = {};       // path -> data URL kept for display after publish (CDN lag)
  let dirty = 0;
  let saving = false;

  /* ---------- helpers ---------- */
  const $ = (sel, el = document) => el.querySelector(sel);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (bytes) => { let s = ""; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  const slug = (s) => String(s || "project").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 50) || "project";
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function notice(msg, isError, ms = 4200) {
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    const n = document.createElement("div");
    n.className = "notice" + (isError ? " error" : "");
    n.textContent = msg;
    document.body.appendChild(n);
    if (ms) setTimeout(() => n.remove(), ms);
    return n;
  }

  /* ---------- crypto: code -> key -> token ---------- */
  async function deriveKey(code, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function unlock(code) {
    const key = await deriveKey(code, unb64(access.salt), access.iterations);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(access.iv) }, key, unb64(access.data));
    return JSON.parse(dec.decode(plain)).token;
  }
  async function lockToken(code, tok) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const iterations = 600000;
    const key = await deriveKey(code, salt, iterations);
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify({ token: tok })));
    return { version: 1, repo: access.repo, iterations, salt: b64(salt), iv: b64(iv), data: b64(data) };
  }

  /* ---------- GitHub ---------- */
  async function gh(path, opts = {}) {
    const res = await fetch(`https://api.github.com${path}`, {
      ...opts,
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
    });
    if (!res.ok) {
      let m = ""; try { m = (await res.json()).message; } catch (e) {}
      const err = new Error(`GitHub ${res.status}: ${m || res.statusText}`); err.status = res.status; throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  const R = () => `/repos/${repo.owner}/${repo.name}`;

  async function loadLatestContent() {
    const f = await gh(`${R()}/contents/content.json?ref=${encodeURIComponent(repo.branch)}&t=${Date.now()}`);
    return JSON.parse(dec.decode(unb64(f.content.replace(/\n/g, ""))));
  }

  // one commit containing every changed file: [{ path, base64 }]
  async function commitFiles(files, message) {
    const ref = await gh(`${R()}/git/ref/heads/${encodeURIComponent(repo.branch)}`);
    const parent = await gh(`${R()}/git/commits/${ref.object.sha}`);
    const tree = [];
    for (const f of files) {
      const blob = await gh(`${R()}/git/blobs`, { method: "POST", body: JSON.stringify({ content: f.base64, encoding: "base64" }) });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await gh(`${R()}/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: parent.tree.sha, tree }) });
    const commit = await gh(`${R()}/git/commits`, { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [ref.object.sha] }) });
    await gh(`${R()}/git/refs/heads/${encodeURIComponent(repo.branch)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });
  }

  /* ---------- images ---------- */
  function readImage(file, maxSide = 2000) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith("image/")) return reject(new Error(`${file.name} is not an image`));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        const dataUrl = cv.toDataURL("image/jpeg", 0.86);
        const path = `images/uploads/${slug(file.name.replace(/\.[^.]+$/, ""))}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
        pending[path] = dataUrl; shown[path] = dataUrl;
        resolve(path);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}`)); };
      img.src = url;
    });
  }
  function pickFiles(multiple) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = "image/*"; input.multiple = !!multiple;
      input.onchange = () => resolve([...input.files]);
      input.click();
    });
  }
  async function filesToPaths(files) {
    const out = [];
    for (const f of files) { try { out.push(await readImage(f)); } catch (e) { notice(e.message, true); } }
    return out;
  }

  /* ---------- state changes ---------- */
  function changed() { dirty++; updateToolbar(); }
  function setPath(path, value) {
    const parts = path.split("."); let o = P.state.content;
    while (parts.length > 1) { const k = parts.shift(); o[k] = o[k] || {}; o = o[k]; }
    o[parts[0]] = value;
  }
  function rerender() { const y = window.scrollY; P.render(); window.scrollTo(0, y); }

  /* ---------- decorate the rendered page ---------- */
  function decorate() {
    document.body.classList.add("editing");
    // inline text
    document.querySelectorAll("[data-field]").forEach((el) => {
      const multi = el.getAttribute("contenteditable") === "true";
      if (!multi && el.contentEditable !== "plaintext-only") el.contentEditable = "true"; // older browsers
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" && !multi) { e.preventDefault(); el.blur(); } });
      el.addEventListener("paste", (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData("text/plain");
        document.execCommand("insertText", false, multi ? text : text.replace(/\s*\n\s*/g, " "));
      });
      el.addEventListener("input", () => {
        const v = el.innerText.replace(/ /g, " ").replace(/\n{3,}/g, "\n\n");
        setPath(el.dataset.field, multi ? v.trim() : v.replace(/\s*\n\s*/g, " ").trim());
        document.querySelectorAll(`[data-field="${el.dataset.field}"]`).forEach((o) => { if (o !== el) o.innerText = v; });
        changed();
      });
    });

    // photo
    const ps = $('[data-slot="photo"]');
    if (ps) {
      ps.innerHTML = `<div class="ctl"><button data-a="photo">Change photo</button>${P.state.content.profile.photo ? `<button data-a="nophoto" class="danger">Remove</button>` : ""}</div>`;
      ps.querySelector('[data-a="photo"]').onclick = async () => {
        const [file] = await pickFiles(false); if (!file) return;
        const [path] = await filesToPaths([file]); if (!path) return;
        P.state.content.profile.photo = path; changed(); rerender();
      };
      const rm = ps.querySelector('[data-a="nophoto"]');
      if (rm) rm.onclick = () => { P.state.content.profile.photo = ""; changed(); rerender(); };
    }

    // project cards
    const projects = P.state.content.projects;
    document.querySelectorAll(".card-wrap").forEach((wrap) => {
      const i = +wrap.dataset.index;
      const ctl = document.createElement("div");
      ctl.className = "ctl";
      ctl.innerHTML = `<button data-a="edit">Edit</button><button data-a="up" ${i === 0 ? "disabled" : ""} aria-label="Move earlier">↑</button><button data-a="down" ${i === projects.length - 1 ? "disabled" : ""} aria-label="Move later">↓</button><button data-a="del" class="danger">Delete</button>`;
      wrap.prepend(ctl);
      wrap.querySelector(".card").addEventListener("click", (e) => { e.preventDefault(); projectDialog(i); });
      ctl.querySelector('[data-a="edit"]').onclick = () => projectDialog(i);
      ctl.querySelector('[data-a="up"]').onclick = () => { [projects[i - 1], projects[i]] = [projects[i], projects[i - 1]]; changed(); rerender(); };
      ctl.querySelector('[data-a="down"]').onclick = () => { [projects[i + 1], projects[i]] = [projects[i], projects[i + 1]]; changed(); rerender(); };
      ctl.querySelector('[data-a="del"]').onclick = () => {
        confirmDialog(`Delete “${projects[i].title || "Untitled"}”?`, "It will disappear from the site when you publish.", "Delete", () => { projects.splice(i, 1); changed(); rerender(); });
      };
    });

    const add = $('[data-slot="add-project"]');
    if (add) {
      add.innerHTML = `<button class="add-card">+ Add project</button>`;
      add.firstChild.onclick = () => projectDialog(-1);
    }

    const cs = $('[data-slot="contact"]');
    if (cs) {
      cs.innerHTML = `<div class="ctl"><button data-a="contact">Edit contact details</button></div>`;
      cs.querySelector("button").onclick = contactDialog;
    }
    toolbar();
  }

  /* ---------- dialogs ---------- */
  function dialog(html, onMount) {
    const back = document.createElement("div");
    back.className = "dlg-back";
    back.innerHTML = `<div class="dlg" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(back);
    document.body.style.overflow = "hidden";
    const close = () => { back.remove(); if (!document.querySelector(".dlg-back")) document.body.style.overflow = ""; };
    back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
    onMount(back.firstChild, close);
    const first = back.querySelector("input, textarea"); if (first) first.focus();
    return close;
  }

  function confirmDialog(title, text, okLabel, onOk) {
    dialog(`<h3>${esc(title)}</h3><p style="color:var(--muted)">${esc(text)}</p>
      <div class="dlg-actions"><button class="btn ghost" data-a="no">Cancel</button><button class="btn" data-a="yes">${esc(okLabel)}</button></div>`,
      (d, close) => { d.querySelector('[data-a="no"]').onclick = close; d.querySelector('[data-a="yes"]').onclick = () => { close(); onOk(); }; });
  }

  function projectDialog(index) {
    const isNew = index < 0;
    const draft = isNew ? { id: "", title: "", category: "", year: String(new Date().getFullYear()), description: "", images: [] } : clone(P.state.content.projects[index]);
    dialog(`
      <h3>${isNew ? "New project" : "Edit project"}</h3>
      <label class="f-label" for="pf-title">Title</label>
      <input class="f-input" id="pf-title" value="${esc(draft.title)}" placeholder="e.g. Brand identity for Herbora">
      <div class="f-row">
        <div><label class="f-label" for="pf-cat">Category</label><input class="f-input" id="pf-cat" value="${esc(draft.category)}" placeholder="e.g. Typography · Poster"></div>
        <div><label class="f-label" for="pf-year">Year</label><input class="f-input" id="pf-year" value="${esc(draft.year)}"></div>
      </div>
      <label class="f-label" for="pf-desc">Description</label>
      <textarea class="f-input" id="pf-desc" placeholder="What is the project, and what did you explore?">${esc(draft.description)}</textarea>
      <label class="f-label">Pictures</label>
      <div class="thumbs" id="pf-thumbs"></div>
      <p class="f-hint">The first picture is the cover shown on the home page. Large pictures are resized automatically.</p>
      <div class="dlg-actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn" data-a="ok">${isNew ? "Add project" : "Done"}</button></div>`,
      (d, close) => {
        const thumbs = d.querySelector("#pf-thumbs");
        const drawThumbs = () => {
          thumbs.innerHTML = draft.images.map((src, k) => `
            <div class="thumb"><div class="thumb-img">${k === 0 ? `<span class="thumb-cover">Cover</span>` : ""}<img src="${esc(P.state.resolve(src))}" alt=""></div>
            <div class="ctl"><button data-k="${k}" data-m="-1" ${k === 0 ? "disabled" : ""} aria-label="Move earlier">←</button><button data-k="${k}" data-m="1" ${k === draft.images.length - 1 ? "disabled" : ""} aria-label="Move later">→</button><button data-k="${k}" data-m="x" class="danger">Remove</button></div></div>`).join("")
            + `<button class="add-card add-images" data-a="addimg">+ Add pictures</button>`;
          thumbs.querySelectorAll("[data-m]").forEach((b) => b.onclick = () => {
            const k = +b.dataset.k, m = b.dataset.m;
            if (m === "x") draft.images.splice(k, 1);
            else { const j = k + +m; [draft.images[k], draft.images[j]] = [draft.images[j], draft.images[k]]; }
            drawThumbs();
          });
          thumbs.querySelector('[data-a="addimg"]').onclick = async () => {
            const files = await pickFiles(true); if (!files.length) return;
            const n = notice("Preparing pictures…", false, 0);
            draft.images.push(...await filesToPaths(files)); n.remove(); drawThumbs();
          };
        };
        drawThumbs();
        d.querySelector('[data-a="cancel"]').onclick = close;
        d.querySelector('[data-a="ok"]').onclick = () => {
          draft.title = d.querySelector("#pf-title").value.trim();
          draft.category = d.querySelector("#pf-cat").value.trim();
          draft.year = d.querySelector("#pf-year").value.trim();
          draft.description = d.querySelector("#pf-desc").value.trim();
          if (!draft.title) { d.querySelector("#pf-title").focus(); return notice("Please give the project a title.", true); }
          const list = P.state.content.projects;
          if (!draft.id) {
            let id = slug(draft.title), n = 2;
            while (list.some((p) => p.id === id)) id = `${slug(draft.title)}-${n++}`;
            draft.id = id;
          }
          if (isNew) list.push(draft); else list[index] = draft;
          close(); changed(); rerender();
          if (isNew) document.querySelector(".grid .card-wrap:last-of-type")?.scrollIntoView({ block: "center" });
        };
      });
  }

  function contactDialog() {
    const p = P.state.content.profile;
    const fields = [["email", "Email", "you@example.com"], ["phone", "Phone", "+250 7xx xxx xxx"], ["location", "Based in", "Kigali, Rwanda"],
      ["instagram", "Instagram link", "instagram.com/yourname"], ["behance", "Behance link", "behance.net/yourname"], ["linkedin", "LinkedIn link", "linkedin.com/in/yourname"]];
    dialog(`<h3>Contact details</h3><p class="f-hint">Leave a box empty to hide it from the site.</p>
      ${fields.map(([k, l, ph]) => `<label class="f-label" for="cf-${k}">${l}</label><input class="f-input" id="cf-${k}" value="${esc(p[k] || "")}" placeholder="${esc(ph)}">`).join("")}
      <div class="dlg-actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn" data-a="ok">Done</button></div>`,
      (d, close) => {
        d.querySelector('[data-a="cancel"]').onclick = close;
        d.querySelector('[data-a="ok"]').onclick = () => {
          fields.forEach(([k]) => { p[k] = d.querySelector(`#cf-${k}`).value.trim(); });
          close(); changed(); rerender();
        };
      });
  }

  function changeCodeDialog() {
    dialog(`<h3>Change admin code</h3><p class="f-hint">Use at least 10 characters. Mixing words and numbers makes it much harder to guess. Nobody can recover it for you, so keep it somewhere safe.</p>
      <label class="f-label" for="cc-1">New code</label><input class="f-input" id="cc-1" type="password" autocomplete="new-password">
      <label class="f-label" for="cc-2">Type it again</label><input class="f-input" id="cc-2" type="password" autocomplete="new-password">
      <div class="dlg-actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn" data-a="ok">Save new code</button></div>`,
      (d, close) => {
        d.querySelector('[data-a="cancel"]').onclick = close;
        d.querySelector('[data-a="ok"]').onclick = async () => {
          const a = d.querySelector("#cc-1").value, b = d.querySelector("#cc-2").value;
          if (a.length < 10) return notice("The code needs at least 10 characters.", true);
          if (a !== b) return notice("The two codes don't match.", true);
          const btn = d.querySelector('[data-a="ok"]'); btn.disabled = true; btn.textContent = "Saving…";
          try {
            const next = await lockToken(a, token);
            await commitFiles([{ path: "admin/access.json", base64: b64(enc.encode(JSON.stringify(next, null, 2) + "\n")) }], "Change admin code");
            access = next; close(); notice("Admin code changed. Use the new code next time.");
          } catch (e) { btn.disabled = false; btn.textContent = "Save new code"; notice(e.message, true, 8000); }
        };
      });
  }

  /* ---------- toolbar ---------- */
  function toolbar() {
    if ($(".toolbar")) return updateToolbar();
    const t = document.createElement("div");
    t.className = "toolbar";
    t.innerHTML = `<div class="wrap">
      <div class="toolbar-status"><span class="dot"></span><span class="txt"></span></div>
      <div class="toolbar-actions">
        <a href="../" target="_blank" rel="noopener">View live site</a>
        <button data-a="backup">Download backup</button>
        <button data-a="code">Change code</button>
        <button data-a="lock">Lock</button>
        <button data-a="save" class="primary">Save &amp; publish</button>
      </div></div>`;
    document.body.appendChild(t);
    t.querySelector('[data-a="save"]').onclick = publish;
    t.querySelector('[data-a="code"]').onclick = changeCodeDialog;
    t.querySelector('[data-a="backup"]').onclick = () => {
      const blob = new Blob([JSON.stringify(P.state.content, null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "content-backup.json"; a.click();
    };
    t.querySelector('[data-a="lock"]').onclick = () => {
      if (dirty && !confirm("You have unpublished changes. Lock anyway and lose them?")) return;
      dirty = 0; token = null; location.reload();
    };
    updateToolbar();
  }
  function updateToolbar() {
    const s = $(".toolbar-status"); if (!s) return;
    s.classList.toggle("dirty", dirty > 0);
    s.querySelector(".txt").innerHTML = saving ? "<strong>Publishing…</strong>"
      : dirty ? "<strong>Unpublished changes</strong>"
      : "<strong>Editing mode</strong> · click any text to change it";
    $('.toolbar [data-a="save"]').disabled = saving || !dirty;
  }

  async function publish() {
    if (saving || !dirty) return;
    document.activeElement?.blur?.();
    saving = true; updateToolbar();
    try {
      const c = P.state.content;
      const used = new Set([c.profile.photo, ...c.projects.flatMap((p) => p.images || [])]);
      const files = Object.keys(pending).filter((p) => used.has(p)).map((p) => ({ path: p, base64: pending[p].split(",")[1] }));
      files.push({ path: "content.json", base64: b64(enc.encode(JSON.stringify(c, null, 2) + "\n")) });
      await commitFiles(files, `Update portfolio (${new Date().toISOString().slice(0, 16).replace("T", " ")})`);
      Object.keys(pending).forEach((k) => delete pending[k]);
      dirty = 0;
      notice("Published. The public site updates within a minute or two.", false, 6000);
    } catch (e) {
      notice(e.status === 409 ? "The site changed somewhere else. Reload and try again." : `Could not publish. ${e.message}`, true, 9000);
    } finally { saving = false; updateToolbar(); }
  }

  window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- lock screen ---------- */
  function lockScreen(message) {
    document.getElementById("app").innerHTML = `
      <div class="lock"><form class="lock-box" autocomplete="off">
        <span class="brand-mark" style="color:var(--maroon)">${P.LOGO}</span>
        <h1>Owner access</h1>
        <p>${message || "Enter your admin code to edit the portfolio."}</p>
        <input type="password" id="code" placeholder="Admin code" autocomplete="current-password" ${access ? "" : "disabled"}>
        <button class="btn" type="submit" ${access ? "" : "disabled"}>Unlock</button>
        <div class="lock-error" id="lock-error"></div>
      </form></div>`;
    const form = $(".lock-box"), err = $("#lock-error");
    if (access) $("#code").focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button"), code = $("#code").value;
      if (!code) return;
      btn.disabled = true; btn.textContent = "Checking…"; err.textContent = "";
      try {
        token = await unlock(code);
      } catch (x) {
        await new Promise((r) => setTimeout(r, 900));
        btn.disabled = false; btn.textContent = "Unlock"; err.textContent = "That code isn't right."; $("#code").select();
        return;
      }
      try {
        repo = access.repo;
        P.state.content = await loadLatestContent();
        const raw = `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${repo.branch}/`;
        P.state.resolve = (p) => shown[p] || (/^(data:|https?:|blob:)/.test(p) ? p : raw + p);
        P.state.edit = true;
        history.replaceState(null, "", location.pathname);
        P.render();
      } catch (x) {
        btn.disabled = false; btn.textContent = "Unlock";
        err.textContent = x.status === 401 ? "The code is right, but the GitHub key has expired. See the README to renew it." : `Could not reach GitHub. ${x.message}`;
      }
    };
  }

  async function start() {
    try {
      const r = await fetch(`access.json?v=${Date.now()}`, { cache: "no-store" });
      if (r.ok) access = await r.json();
    } catch (e) {}
    lockScreen(access ? "" : "Editing has not been set up yet. Follow the steps in the README to switch it on.");
  }

  window.PortfolioEdit = { decorate };
  start();
})();

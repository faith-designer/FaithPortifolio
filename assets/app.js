/* Faith Businge portfolio — renders the whole site from content.json.
   The admin page (admin/) reuses this file with edit mode switched on. */
(function () {
  const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="90 155 200 265" fill="currentColor"><path d="M 253.976562 287.617188 C 271.433594 290.324219 284.789062 305.414062 284.789062 323.632812 L 284.789062 379.566406 C 284.789062 399.699219 268.46875 416.019531 248.332031 416.019531 L 189.425781 416.019531 L 189.425781 388.902344 L 220.804688 388.902344 C 238.335938 388.902344 252.539062 380.15625 252.539062 369.359375 L 252.539062 339.375 C 252.539062 328.578125 238.335938 319.828125 220.804688 319.828125 L 139.632812 319.828125 L 139.632812 255.316406 L 221.355469 255.316406 C 238.882812 255.316406 253.085938 246.566406 253.085938 235.769531 L 253.085938 205.785156 C 253.085938 194.988281 238.882812 186.242188 221.355469 186.242188 L 94.019531 186.242188 L 94.019531 159.203125 L 248.332031 159.203125 C 268.46875 159.203125 284.789062 175.535156 284.789062 195.660156 L 284.789062 251.589844 C 284.789062 269.808594 271.433594 284.902344 253.976562 287.617188"/><path d="M 120.316406 244.191406 L 120.316406 388.902344 L 139.632812 388.902344 L 139.632812 339.144531 L 217.621094 339.144531 L 217.621094 369.597656 L 170.085938 369.597656 L 170.085938 388.902344 L 170.117188 388.902344 L 170.117188 416.019531 L 94.019531 416.019531 L 94.019531 205.558594 L 218.167969 205.558594 L 218.167969 236.011719 L 120.746094 236.011719 C 120.457031 238.648438 120.316406 241.382812 120.316406 244.191406"/></svg>`;
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const pad = (n) => String(n).padStart(2, "0");

  const state = {
    content: null,
    edit: false,
    // turns a stored path ("images/projects/x.jpg") into a usable src
    resolve: (p) => p,
  };

  function field(path, tag, cls, text, multiline) {
    const attrs = state.edit
      ? ` data-field="${path}" contenteditable="${multiline ? "true" : "plaintext-only"}" spellcheck="true"` : "";
    return `<${tag} class="${cls}"${attrs}>${esc(text)}</${tag}>`;
  }

  function contactItems(p) {
    const items = [];
    if (p.email) items.push(["Email", `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>`]);
    if (p.phone) items.push(["Phone", `<a href="tel:${esc(p.phone.replace(/\s/g, ""))}">${esc(p.phone)}</a>`]);
    if (p.location) items.push(["Based in", `<span class="value">${esc(p.location)}</span>`]);
    const link = (url) => /^https?:\/\//i.test(url) ? url : "https://" + url;
    if (p.instagram) items.push(["Instagram", `<a href="${esc(link(p.instagram))}" target="_blank" rel="noopener">${esc(p.instagram.replace(/^https?:\/\/(www\.)?/, ""))}</a>`]);
    if (p.behance) items.push(["Behance", `<a href="${esc(link(p.behance))}" target="_blank" rel="noopener">${esc(p.behance.replace(/^https?:\/\/(www\.)?/, ""))}</a>`]);
    if (p.linkedin) items.push(["LinkedIn", `<a href="${esc(link(p.linkedin))}" target="_blank" rel="noopener">${esc(p.linkedin.replace(/^https?:\/\/(www\.)?/, ""))}</a>`]);
    return items;
  }

  function render() {
    const c = state.content, p = c.profile, s = c.sections || {};
    document.title = `${p.name} — ${p.role}`;
    const photo = p.photo
      ? `<div class="portrait-frame"><img src="${esc(state.resolve(p.photo))}" alt="Portrait of ${esc(p.name)}"></div>`
      : `<div class="portrait-frame empty">${LOGO}</div>`;

    const cards = c.projects.map((pr, i) => `
      <div class="card-wrap" data-index="${i}">
        <a class="card" href="#${esc(pr.id)}" data-open="${i}">
          <div class="card-media">${pr.images && pr.images[0]
            ? `<img loading="lazy" src="${esc(state.resolve(pr.images[0]))}" alt="${esc(pr.title)}">`
            : `<span class="card-cat">No image yet</span>`}</div>
          <div class="card-meta">
            <span class="card-num">${pad(i + 1)}</span>
            <h3 class="card-title">${esc(pr.title || "Untitled project")}</h3>
            <span class="card-cat">${esc(pr.category)}</span>
          </div>
        </a>
      </div>`).join("");

    const contacts = contactItems(p);

    document.getElementById("app").innerHTML = `
      <header class="site-header"><div class="wrap">
        <a class="brand" href="#top"><span class="brand-mark">${LOGO}</span><span class="brand-name">${esc(p.name)}</span></a>
        <nav class="nav"><a href="#work">Work</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
      </div></header>

      <main id="top">
        <section class="hero"><div class="wrap">
          <div>
            ${field("profile.role", "p", "eyebrow", p.role)}
            ${field("profile.name", "h1", "", p.name)}
            ${field("profile.greeting", "p", "greeting", p.greeting)}
            ${field("profile.intro", "p", "intro", p.intro, true)}
            <div class="hero-actions"><a class="btn" href="#work">View my work</a><a class="btn ghost" href="#contact">Get in touch</a></div>
          </div>
          <div class="portrait">${photo}<div class="edit-slot" data-slot="photo"></div></div>
        </div></section>

        <section class="section" id="work"><div class="wrap">
          <div class="section-head">
            <div>${field("sections.workTitle", "h2", "", s.workTitle || "Selected Work")}</div>
            <div>${field("sections.workIntro", "p", "", s.workIntro || "", true)}<div class="count" style="margin-top:12px">${c.projects.length} project${c.projects.length === 1 ? "" : "s"}</div></div>
          </div>
          <div class="grid">${cards}<div class="edit-slot" data-slot="add-project"></div></div>
          ${c.projects.length ? "" : `<p class="empty-note">No projects yet.</p>`}
        </div></section>

        <section class="section about" id="about"><div class="wrap">
          <div><p class="eyebrow">About</p><h2>${esc(p.name)}</h2></div>
          <div>
            ${field("profile.statement", "p", "statement", p.statement, true)}
            ${field("profile.intro", "p", "about-body", p.intro, true)}
          </div>
        </div></section>

        <section class="section contact" id="contact"><div class="wrap">
          <div class="section-head"><h2>Let's work together</h2><p>Have a project, a brand or an event that needs a visual voice? Reach out.</p></div>
          <ul class="contact-list">${contacts.map(([l, v]) => `<li><span class="label">${l}</span>${v}</li>`).join("")}</ul>
          ${contacts.length ? "" : `<p style="margin:0">Contact details coming soon.</p>`}
          <div class="edit-slot" data-slot="contact"></div>
        </div></section>
      </main>

      <footer class="site-footer"><div class="wrap"><span>© ${new Date().getFullYear()} ${esc(p.name)}</span><span>${esc(p.role)}</span></div></footer>

      <div class="viewer" id="viewer" aria-modal="true" role="dialog"></div>`;

    document.querySelectorAll("[data-open]").forEach((a) => a.addEventListener("click", (e) => {
      if (state.edit) { e.preventDefault(); return; }
    }));
    if (window.PortfolioEdit) window.PortfolioEdit.decorate();
    route();
  }

  function openProject(i) {
    const c = state.content, pr = c.projects[i], v = document.getElementById("viewer");
    if (!pr) return closeProject();
    const n = c.projects.length;
    const prev = c.projects[(i - 1 + n) % n], next = c.projects[(i + 1) % n];
    v.innerHTML = `
      <div class="viewer-bar"><div class="wrap">
        <a class="brand" href="#work"><span class="brand-mark">${LOGO}</span><span class="brand-name">${esc(c.profile.name)}</span></a>
        <div class="viewer-nav">
          <a class="icon-btn" href="#${esc(prev.id)}" aria-label="Previous project">Prev</a>
          <a class="icon-btn" href="#${esc(next.id)}" aria-label="Next project">Next</a>
          <a class="icon-btn" href="#work" aria-label="Close">Close</a>
        </div>
      </div></div>
      <div class="wrap viewer-body">
        <div class="viewer-info">
          <span class="card-num">${pad(i + 1)}</span>
          <h2>${esc(pr.title)}</h2>
          <div class="meta">${esc(pr.category)}${pr.year ? " · " + esc(pr.year) : ""}</div>
          <p>${esc(pr.description)}</p>
        </div>
        <div class="viewer-images">${(pr.images || []).map((src) =>
          `<img src="${esc(state.resolve(src))}" alt="${esc(pr.title)}">`).join("")}</div>
      </div>`;
    v.classList.add("open");
    v.scrollTop = 0;
    document.body.style.overflow = "hidden";
  }

  function closeProject() {
    const v = document.getElementById("viewer");
    if (v) { v.classList.remove("open"); v.innerHTML = ""; }
    document.body.style.overflow = "";
  }

  function route() {
    if (state.edit) return closeProject();
    const id = decodeURIComponent(location.hash.slice(1));
    const i = state.content.projects.findIndex((p) => p.id === id);
    if (i >= 0) openProject(i); else {
      const wasOpen = document.getElementById("viewer")?.classList.contains("open");
      closeProject();
      if (wasOpen && id) document.getElementById(id)?.scrollIntoView();
    }
  }

  window.addEventListener("hashchange", route);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.getElementById("viewer")?.classList.contains("open")) location.hash = "work";
  });

  async function boot(base) {
    try {
      const res = await fetch(`${base}/content.json?v=${Date.now()}`, { cache: "no-store" });
      state.content = await res.json();
    } catch (e) {
      document.getElementById("app").innerHTML = `<p class="empty-note">Could not load the portfolio content.</p>`;
      return;
    }
    state.resolve = (p) => (/^(data:|https?:|blob:)/.test(p) ? p : `${base}/${p}`);
    render();
  }

  window.Portfolio = { state, render, boot, esc, LOGO };
})();

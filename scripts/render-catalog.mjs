import crypto from "node:crypto";

const PBKDF2_ITERATIONS = 210000;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

function categoryLabel(cat) {
  if (cat === "MONOSPACE") {
    return "Monospace";
  }
  if (cat === "DISPLAY") {
    return "Display";
  }
  if (cat === "SERIF") {
    return "Serif";
  }
  return "Sans";
}

function categoryBadgeClass(cat) {
  if (cat === "MONOSPACE") {
    return "badge-cyan";
  }
  if (cat === "DISPLAY") {
    return "badge-violet";
  }
  return "badge-blue";
}

function cssFallbackStack(cat) {
  if (cat === "MONOSPACE") {
    return "monospace";
  }
  if (cat === "SERIF") {
    return "serif";
  }
  return "sans-serif";
}

function encryptCatalogMarkup(plaintextHtml, password) {
  // Deterministic per-password salt and per-(key, content) IV for idempotent Git builds.
  const salt = crypto
    .createHmac("sha256", "cb-fonts-salt-v1")
    .update(password, "utf8")
    .digest()
    .subarray(0, 16);

  const derivedKey = crypto.pbkdf2Sync(
    Buffer.from(password, "utf8"),
    salt,
    PBKDF2_ITERATIONS,
    32,
    "sha256"
  );

  const contentHash = crypto.createHash("sha256").update(plaintextHtml, "utf8").digest();
  const iv = crypto
    .createHmac("sha256", derivedKey)
    .update(contentHash)
    .digest()
    .subarray(0, 12);

  const cipher = crypto.createCipheriv("aes-256-gcm", derivedKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextHtml, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);

  return {
    v: 1,
    iter: PBKDF2_ITERATIONS,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    ct: combined.toString("base64"),
  };
}

function buildCatalogBodyContent(indexDocument, stylesheetByFamily, includeLockButton) {
  const publicOrigin = indexDocument.source_info.homepage;
  const families = indexDocument.families;
  const totalVariants = families.reduce((acc, fam) => acc + fam.files.length, 0);

  const familySectionsHtml = families
    .map((fam, idx) => {
      const cat = fam.categories[0] ?? "SANS_SERIF";
      const fallback = cssFallbackStack(cat);
      const stylesheetRel = stylesheetByFamily.get(fam.family) ?? "all.css";
      const importSnippet = `@import url('${publicOrigin}/${stylesheetRel}');`;
      const familySnippet = `font-family: '${fam.family}', ${fallback};`;

      const defaultFile =
        fam.files.find((f) => f.weight === 400 && f.style === "normal") ??
        fam.files.find((f) => f.style === "normal") ??
        fam.files[0];

      const wghtAxis = defaultFile.axes?.find((a) => a.tag === "wght") ?? null;

      const weightButtonsHtml = fam.files
        .map((file) => {
          const isDefault = file === defaultFile;
          const fileWght = file.axes?.find((a) => a.tag === "wght");
          const label = fileWght
            ? `${fileWght.min}-${fileWght.max}${file.style === "italic" ? " Italic" : ""}`
            : `${file.weight}${file.style === "italic" ? " Italic" : ""}`;
          return `<button type="button" class="weight-btn${isDefault ? " is-active" : ""}" data-weight="${file.weight}" data-style="${escapeHtml(file.style)}" data-var-min="${fileWght ? fileWght.min : ""}" data-var-max="${fileWght ? fileWght.max : ""}" aria-pressed="${isDefault ? "true" : "false"}">${escapeHtml(label)}</button>`;
        })
        .join("");

      const filesTableRowsHtml = fam.files
        .map((file) => {
          const axisSummary =
            file.axes && file.axes.length > 0
              ? file.axes.map((a) => `${a.tag} ${a.min}-${a.max}`).join(", ")
              : "Statico";
          const shortHash = `${file.sha256.slice(0, 12)}...${file.sha256.slice(-8)}`;
          return `<tr>
                  <td class="num-col">${file.weight}</td>
                  <td>${escapeHtml(file.style)}</td>
                  <td class="mono-col">${escapeHtml(axisSummary)}</td>
                  <td class="num-col">${escapeHtml(formatBytes(file.size))}</td>
                  <td class="mono-col"><a href="${escapeHtml(file.url)}" class="file-link" download>${escapeHtml(file.path)}</a></td>
                  <td class="mono-col"><button type="button" class="hash-copy-btn" data-copy="${escapeHtml(file.sha256)}" title="Copia SHA-256 completo">${escapeHtml(shortHash)}</button></td>
                </tr>`;
        })
        .join("\n");

      const searchHaystack = `${fam.family} ${stylesheetRel} ${fam.designer ?? ""} ${cat}`.toLowerCase();

      return `      <section class="family-row" data-family-row data-category="${escapeHtml(cat)}" data-search="${escapeHtml(searchHaystack)}">
        <div class="family-meta">
          <div class="family-heading-group">
            <div class="family-title-row">
              <h2 class="family-title">${escapeHtml(fam.family)}</h2>
              <span class="mini-badge ${categoryBadgeClass(cat)}">${escapeHtml(categoryLabel(cat))}</span>
            </div>
            <p class="family-source mono-text">${escapeHtml(stylesheetRel)}</p>
            ${fam.designer ? `<p class="family-designer">${escapeHtml(fam.designer)}</p>` : ""}
          </div>

          <div class="weight-selector" role="group" aria-label="Varianti di peso per ${escapeHtml(fam.family)}">
            ${weightButtonsHtml}
          </div>

          <div class="var-slider-wrap"${wghtAxis ? "" : " hidden"} data-var-wrap>
            <label class="var-slider-label" for="var-wght-${idx}">
              <span>Asse variabile wght</span>
              <output class="mono-text" id="var-wght-out-${idx}" data-var-out>${defaultFile.weight}</output>
            </label>
            <input type="range" id="var-wght-${idx}" class="range-input" min="${wghtAxis ? wghtAxis.min : 100}" max="${wghtAxis ? wghtAxis.max : 900}" step="1" value="${defaultFile.weight}" data-var-slider />
          </div>

          <div class="copy-actions">
            <button type="button" class="action-btn" data-copy="${escapeHtml(importSnippet)}" data-default-label="Copia @import">Copia @import</button>
            <button type="button" class="action-btn" data-copy="${escapeHtml(familySnippet)}" data-default-label="Copia font-family">Copia font-family</button>
          </div>
        </div>

        <div class="family-specimen-col">
          <div
            class="specimen-stage"
            contenteditable="true"
            spellcheck="false"
            role="textbox"
            aria-multiline="true"
            aria-label="Anteprima testo per ${escapeHtml(fam.family)}"
            data-specimen
            style="font-family: '${escapeHtml(fam.family)}', ${fallback}; font-weight: ${defaultFile.weight}; font-style: ${escapeHtml(defaultFile.style)};"
          >Sphinx of black quartz, judge my vow. 0123456789</div>

          <details class="files-disclosure">
            <summary class="files-summary">
              <span>Mostra file e checksum (${fam.files.length})</span>
            </summary>
            <div class="table-scroll">
              <table class="files-table">
                <thead>
                  <tr>
                    <th scope="col">Peso</th>
                    <th scope="col">Stile</th>
                    <th scope="col">Assi</th>
                    <th scope="col">Dimensione</th>
                    <th scope="col">File TTF</th>
                    <th scope="col">SHA-256</th>
                  </tr>
                </thead>
                <tbody>
${filesTableRowsHtml}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>`;
    })
    .join("\n\n");

  const lockBtnHtml = includeLockButton
    ? `<button type="button" class="action-btn" id="lock-session-btn">Blocca sessione</button>`
    : "";

  return `  <div class="shell">
    <header class="site-header">
      <div class="header-copy">
        <h1 class="site-title">fonts.cristianobleve.com</h1>
        <p class="site-subtitle">${families.length} famiglie tipografiche attive, ${totalVariants} file indicizzati per web e ArtCraft.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="action-btn" data-copy="@import url('${escapeHtml(publicOrigin)}/all.css');" data-default-label="Copia @import globale">Copia @import globale</button>
        <button type="button" class="action-btn" data-copy="${escapeHtml(publicOrigin)}/index.json" data-default-label="Copia URL index.json">Copia URL index.json</button>
        <button type="button" class="action-btn" data-theme-toggle aria-label="Cambia tema colore">Cambia tema</button>
        ${lockBtnHtml}
      </div>
    </header>

    <nav class="controls-bar" aria-label="Controlli catalogo tipografico">
      <div class="controls-grid">
        <div class="field-group">
          <label class="field-label" for="search-input">Cerca famiglia o cartella</label>
          <input type="search" id="search-input" class="text-input" placeholder="Es. Geist, Aeonik, Space Mono" autocomplete="off" />
        </div>

        <div class="field-group">
          <span class="field-label" id="cat-group-label">Categoria</span>
          <div class="filter-tabs" role="group" aria-labelledby="cat-group-label">
            <button type="button" class="filter-tab" data-cat-filter="ALL" aria-pressed="true">Tutti</button>
            <button type="button" class="filter-tab" data-cat-filter="SANS_SERIF" aria-pressed="false">Sans</button>
            <button type="button" class="filter-tab" data-cat-filter="MONOSPACE" aria-pressed="false">Monospace</button>
            <button type="button" class="filter-tab" data-cat-filter="DISPLAY" aria-pressed="false">Display</button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="sample-input">Testo di prova</label>
          <input type="text" id="sample-input" class="text-input" value="Sphinx of black quartz, judge my vow. 0123456789" />
        </div>

        <div class="field-group">
          <label class="field-label" for="size-slider">
            <span>Dimensione</span>
            <output id="size-output" class="mono-text">40px</output>
          </label>
          <input type="range" id="size-slider" class="range-input" min="18" max="88" value="40" />
        </div>
      </div>
    </nav>

    <div class="catalog-status" id="results-count" aria-live="polite">
      Visualizzate ${families.length} di ${families.length} famiglie
    </div>

    <main id="catalog-list">
${familySectionsHtml}

      <div class="empty-state" id="empty-state" hidden>
        <p class="empty-text">Nessuna famiglia corrisponde ai criteri di ricerca selezionati.</p>
        <button type="button" class="action-btn" id="reset-filters-btn">Ripristina filtri</button>
      </div>
    </main>
  </div>`;
}

const SHARED_STYLES = `
    :root {
      color-scheme: light dark;
      --bg: #f6f6f7;
      --surface: #ffffff;
      --surface-raised: linear-gradient(180deg, #ffffff 0%, #f4f4f6 100%);
      --surface-hover: #f1f1f4;
      --fg: #09090b;
      --fg-muted: #52525b;
      --border: #e4e4e7;
      --border-strong: #d4d4d8;
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.06), 0 0 0 1px var(--border);
      --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04), 0 0 0 1px var(--border);
      --shadow-btn: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--border-strong);
      --primary-bg: linear-gradient(180deg, #27272a 0%, #09090b 100%);
      --primary-fg: #ffffff;
      --primary-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 2px 6px rgba(0, 0, 0, 0.22), 0 0 0 1px #09090b;
      --blue: #0070f3;
      --blue-bg: rgba(0, 112, 243, 0.1);
      --blue-border: rgba(0, 112, 243, 0.28);
      --emerald: #059669;
      --emerald-bg: rgba(16, 185, 129, 0.12);
      --emerald-border: rgba(16, 185, 129, 0.28);
      --cyan: #0891b2;
      --cyan-bg: rgba(6, 182, 212, 0.12);
      --violet: #7c3aed;
      --violet-bg: rgba(139, 92, 246, 0.12);
      --danger: #dc2626;
      --font-ui: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      --font-mono: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --specimen-size: 40px;
      --duration-quick: 150ms;
      --duration-base: 240ms;
      --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
      --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #08080a;
        --surface: #111114;
        --surface-raised: linear-gradient(180deg, #1b1b20 0%, #131317 100%);
        --surface-hover: #1c1c21;
        --fg: #f4f4f5;
        --fg-muted: #9898a3;
        --border: rgba(255, 255, 255, 0.08);
        --border-strong: rgba(255, 255, 255, 0.14);
        --shadow-sm: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 2px 6px rgba(0, 0, 0, 0.45), 0 0 0 1px var(--border);
        --shadow-md: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 10px 28px rgba(0, 0, 0, 0.5), 0 0 0 1px var(--border);
        --shadow-btn: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 2px 4px rgba(0, 0, 0, 0.45), 0 0 0 1px var(--border-strong);
        --primary-bg: linear-gradient(180deg, #ffffff 0%, #e4e4e7 100%);
        --primary-fg: #09090b;
        --primary-shadow: inset 0 1px 0 #ffffff, 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.85);
        --blue: #3b9eff;
        --blue-bg: rgba(0, 112, 243, 0.16);
        --blue-border: rgba(59, 158, 255, 0.35);
        --emerald: #34d399;
        --emerald-bg: rgba(16, 185, 129, 0.15);
        --emerald-border: rgba(52, 211, 153, 0.3);
        --cyan: #22d3ee;
        --cyan-bg: rgba(6, 182, 212, 0.15);
        --violet: #a78bfa;
        --violet-bg: rgba(139, 92, 246, 0.16);
        --danger: #ef4444;
      }
    }

    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #08080a;
      --surface: #111114;
      --surface-raised: linear-gradient(180deg, #1b1b20 0%, #131317 100%);
      --surface-hover: #1c1c21;
      --fg: #f4f4f5;
      --fg-muted: #9898a3;
      --border: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.14);
      --shadow-sm: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 2px 6px rgba(0, 0, 0, 0.45), 0 0 0 1px var(--border);
      --shadow-md: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 10px 28px rgba(0, 0, 0, 0.5), 0 0 0 1px var(--border);
      --shadow-btn: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 2px 4px rgba(0, 0, 0, 0.45), 0 0 0 1px var(--border-strong);
      --primary-bg: linear-gradient(180deg, #ffffff 0%, #e4e4e7 100%);
      --primary-fg: #09090b;
      --primary-shadow: inset 0 1px 0 #ffffff, 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.85);
      --blue: #3b9eff;
      --blue-bg: rgba(0, 112, 243, 0.16);
      --blue-border: rgba(59, 158, 255, 0.35);
      --emerald: #34d399;
      --emerald-bg: rgba(16, 185, 129, 0.15);
      --emerald-border: rgba(52, 211, 153, 0.3);
      --cyan: #22d3ee;
      --cyan-bg: rgba(6, 182, 212, 0.15);
      --violet: #a78bfa;
      --violet-bg: rgba(139, 92, 246, 0.16);
      --danger: #ef4444;
    }

    :root[data-theme="light"] {
      color-scheme: light;
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    ::selection {
      background-color: var(--blue);
      color: #ffffff;
    }

    html {
      background-color: var(--bg);
      color: var(--fg);
      font-family: var(--font-ui);
      font-size: 15px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      scrollbar-color: var(--border-strong) var(--bg);
    }

    body {
      min-height: 100vh;
      background-color: var(--bg);
      color: var(--fg);
      padding-left: env(safe-area-inset-left);
      padding-right: env(safe-area-inset-right);
      padding-bottom: calc(64px + env(safe-area-inset-bottom));
    }

    :focus-visible {
      outline: 2px solid var(--blue);
      outline-offset: 2px;
    }

    [hidden] {
      display: none !important;
    }

    .shell {
      max-width: 1320px;
      margin: 0 auto;
      padding: 0 clamp(16px, 4vw, 48px);
    }

    .site-header {
      padding-top: calc(clamp(28px, 4vw, 48px) + env(safe-area-inset-top));
      padding-bottom: clamp(20px, 3vw, 32px);
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    @media (min-width: 900px) {
      .site-header {
        flex-direction: row;
        align-items: flex-end;
        justify-content: space-between;
      }
    }

    .header-copy {
      max-width: 68ch;
    }

    .site-title {
      font-size: clamp(1.5rem, 2.5vw, 2.1rem);
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.15;
    }

    .site-subtitle {
      margin-top: 6px;
      color: var(--fg-muted);
      font-size: 0.9rem;
      font-variant-numeric: tabular-nums;
    }

    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }

    .gate-main {
      margin-top: clamp(32px, 6vw, 64px);
      max-width: 440px;
      padding: 28px;
      border-radius: 16px;
      corner-shape: squircle;
      background: var(--surface);
      box-shadow: var(--shadow-md);
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .gate-heading {
      font-size: 1.25rem;
      font-weight: 600;
      letter-spacing: -0.025em;
    }

    .gate-desc {
      margin-top: 6px;
      font-size: 0.875rem;
      color: var(--fg-muted);
    }

    .gate-form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .gate-error {
      font-size: 0.8125rem;
      color: var(--danger);
    }

    .remember-row {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
      color: var(--fg-muted);
      cursor: pointer;
    }

    .remember-row input[type="checkbox"] {
      width: 18px;
      height: 18px;
      accent-color: var(--blue);
    }

    .btn-unlock {
      min-height: 42px;
      padding: 0 18px;
      background: var(--primary-bg);
      color: var(--primary-fg);
      border: none;
      border-radius: 10px;
      corner-shape: squircle;
      box-shadow: var(--primary-shadow);
      font-family: var(--font-ui);
      font-size: 0.85rem;
      font-weight: 500;
      cursor: pointer;
      align-self: flex-start;
      transition: transform var(--duration-quick) var(--ease-spring), filter var(--duration-quick) var(--ease-out), opacity var(--duration-quick) var(--ease-out);
    }

    .btn-unlock:hover:not(:disabled) {
      filter: brightness(1.06);
    }

    .btn-unlock:active:not(:disabled) {
      transform: translateY(1px) scale(0.98);
    }

    .btn-unlock:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .controls-bar {
      position: sticky;
      top: 12px;
      z-index: 20;
      padding: 14px;
      border-radius: 16px;
      corner-shape: squircle;
      background: var(--surface);
      box-shadow: var(--shadow-md);
      margin-bottom: 16px;
    }

    .controls-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
      align-items: end;
    }

    @media (min-width: 720px) {
      .controls-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (min-width: 1180px) {
      .controls-grid {
        grid-template-columns: minmax(0, 1.15fr) auto minmax(0, 1.3fr) minmax(170px, 0.75fr);
        gap: 14px;
      }
    }

    .field-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }

    .field-label {
      font-size: 0.76rem;
      font-weight: 500;
      color: var(--fg-muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-variant-numeric: tabular-nums;
    }

    .text-input {
      width: 100%;
      min-height: 40px;
      padding: 8px 12px;
      background-color: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border-strong);
      border-radius: 10px;
      corner-shape: squircle;
      font-family: var(--font-ui);
      font-size: 0.85rem;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.12);
      caret-color: var(--fg);
      transition: border-color var(--duration-quick) var(--ease-out), box-shadow var(--duration-quick) var(--ease-out);
    }

    .text-input:focus {
      outline: none;
      border-color: var(--blue);
      box-shadow: 0 0 0 3px var(--blue-bg);
    }

    .filter-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 3px;
      border-radius: 10px;
      corner-shape: squircle;
      background: var(--bg);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18), 0 0 0 1px var(--border);
    }

    .filter-tab {
      min-height: 34px;
      padding: 0 12px;
      background-color: transparent;
      color: var(--fg-muted);
      border: none;
      border-radius: 7px;
      font-family: var(--font-ui);
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
      transition: color var(--duration-quick) var(--ease-out), background-color var(--duration-quick) var(--ease-out), box-shadow var(--duration-quick) var(--ease-out);
    }

    .filter-tab:hover {
      color: var(--fg);
    }

    .filter-tab[aria-pressed="true"] {
      background: var(--surface-raised);
      color: var(--fg);
      box-shadow: var(--shadow-btn);
    }

    .range-input {
      width: 100%;
      min-height: 40px;
      accent-color: var(--blue);
      cursor: pointer;
      background: transparent;
    }

    .catalog-status {
      padding: 4px 2px 14px;
      font-size: 0.82rem;
      color: var(--fg-muted);
      font-variant-numeric: tabular-nums;
    }

    #catalog-list {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .family-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 24px;
      padding: clamp(20px, 2.5vw, 28px);
      border-radius: 16px;
      corner-shape: squircle;
      background: var(--surface);
      box-shadow: var(--shadow-sm);
    }

    @media (min-width: 960px) {
      .family-row {
        grid-template-columns: 310px minmax(0, 1fr);
        gap: 36px;
      }
    }

    .family-meta {
      display: flex;
      flex-direction: column;
      gap: 16px;
      align-items: flex-start;
      min-width: 0;
    }

    .family-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .family-title {
      font-size: 1.125rem;
      font-weight: 600;
      letter-spacing: -0.025em;
      line-height: 1.3;
    }

    .mini-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 500;
      line-height: 1.4;
    }

    .badge-blue {
      background-color: var(--blue-bg);
      color: var(--blue);
      border: 1px solid var(--blue-border);
    }

    .badge-cyan {
      background-color: var(--cyan-bg);
      color: var(--cyan);
    }

    .badge-violet {
      background-color: var(--violet-bg);
      color: var(--violet);
    }

    .family-source {
      margin-top: 4px;
      font-size: 0.76rem;
      color: var(--fg-muted);
    }

    .family-designer {
      margin-top: 4px;
      font-size: 0.8125rem;
      color: var(--fg-muted);
      max-width: 36ch;
    }

    .mono-text, .mono-col {
      font-family: var(--font-mono);
    }

    .weight-selector {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .weight-btn {
      min-height: 34px;
      min-width: 42px;
      padding: 4px 10px;
      background: var(--bg);
      color: var(--fg-muted);
      border: none;
      border-radius: 8px;
      box-shadow: 0 0 0 1px var(--border);
      font-family: var(--font-mono);
      font-size: 0.75rem;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      transition: color var(--duration-quick) var(--ease-out), background-color var(--duration-quick) var(--ease-out), box-shadow var(--duration-quick) var(--ease-out), transform var(--duration-quick) var(--ease-spring);
    }

    @media (pointer: coarse) {
      .weight-btn {
        min-height: 44px;
      }
    }

    .weight-btn:hover {
      color: var(--fg);
      box-shadow: 0 0 0 1px var(--border-strong);
    }

    .weight-btn:active {
      transform: translateY(1px) scale(0.97);
    }

    .weight-btn.is-active {
      background: var(--primary-bg);
      color: var(--primary-fg);
      box-shadow: var(--primary-shadow);
    }

    .var-slider-wrap {
      width: 100%;
      max-width: 260px;
    }

    .var-slider-label {
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      color: var(--fg-muted);
      font-variant-numeric: tabular-nums;
    }

    .copy-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .action-btn {
      min-height: 38px;
      padding: 0 14px;
      background: var(--surface-raised);
      color: var(--fg);
      border: none;
      border-radius: 10px;
      corner-shape: squircle;
      box-shadow: var(--shadow-btn);
      font-family: var(--font-ui);
      font-size: 0.8125rem;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: transform var(--duration-quick) var(--ease-spring), filter var(--duration-quick) var(--ease-out), background-color var(--duration-quick) var(--ease-out);
    }

    .action-btn:hover {
      filter: brightness(1.06);
    }

    .action-btn:active {
      transform: translateY(1px) scale(0.98);
    }

    .action-btn.is-copied {
      background: var(--primary-bg);
      color: var(--primary-fg);
      box-shadow: var(--primary-shadow);
    }

    .family-specimen-col {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-width: 0;
    }

    .specimen-stage {
      font-size: var(--specimen-size);
      line-height: 1.22;
      letter-spacing: -0.015em;
      padding: 8px 0;
      word-break: break-word;
      caret-color: var(--blue);
      border-radius: 6px;
    }

    .files-disclosure {
      border-top: 1px solid var(--border);
      padding-top: 12px;
    }

    .files-summary {
      min-height: 40px;
      display: inline-flex;
      align-items: center;
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--fg-muted);
      cursor: pointer;
      user-select: none;
      font-variant-numeric: tabular-nums;
    }

    .files-summary:hover {
      color: var(--fg);
    }

    .table-scroll {
      margin-top: 10px;
      overflow-x: auto;
    }

    .files-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.8125rem;
      text-align: left;
      font-variant-numeric: tabular-nums;
    }

    .files-table th,
    .files-table td {
      padding: 8px 12px 8px 0;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }

    .files-table th {
      color: var(--fg-muted);
      font-weight: 500;
      font-size: 0.75rem;
    }

    .num-col {
      font-family: var(--font-mono);
    }

    .file-link {
      color: var(--fg);
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    .hash-copy-btn {
      min-height: 30px;
      padding: 2px 8px;
      background: var(--bg);
      color: var(--fg-muted);
      border: none;
      border-radius: 6px;
      box-shadow: 0 0 0 1px var(--border);
      font-family: var(--font-mono);
      font-size: 0.75rem;
      cursor: pointer;
      transition: color var(--duration-quick) var(--ease-out), box-shadow var(--duration-quick) var(--ease-out);
    }

    .hash-copy-btn:hover {
      color: var(--fg);
      box-shadow: 0 0 0 1px var(--border-strong);
    }

    .empty-state {
      padding: 48px 28px;
      border-radius: 16px;
      corner-shape: squircle;
      background: var(--surface);
      box-shadow: var(--shadow-sm);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 16px;
    }

    .empty-text {
      color: var(--fg-muted);
      font-size: 0.9rem;
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0ms !important;
        animation-duration: 0ms !important;
      }
    }
`;

const CATALOG_CONTROLLER_SCRIPT = `
      function toggleColorTheme() {
        const root = document.documentElement;
        const current = root.getAttribute("data-theme");
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const isDark = current ? current === "dark" : prefersDark;
        const next = isDark ? "light" : "dark";
        root.setAttribute("data-theme", next);
        localStorage.setItem("cb-fonts-theme", next);
      }

      function bindCatalogControls(scope) {
        const root = document.documentElement;
        const searchInput = scope.querySelector("#search-input");
        const sampleInput = scope.querySelector("#sample-input");
        const sizeSlider = scope.querySelector("#size-slider");
        const sizeOutput = scope.querySelector("#size-output");
        const resultsCount = scope.querySelector("#results-count");
        const emptyState = scope.querySelector("#empty-state");
        const resetBtn = scope.querySelector("#reset-filters-btn");
        const catButtons = Array.from(scope.querySelectorAll("[data-cat-filter]"));
        const rows = Array.from(scope.querySelectorAll("[data-family-row]"));
        const specimens = Array.from(scope.querySelectorAll("[data-specimen]"));

        let activeCat = "ALL";
        const totalFamilies = rows.length;

        function applyFilters() {
          const query = searchInput.value.trim().toLowerCase();
          let visible = 0;

          for (const row of rows) {
            const rowCat = row.getAttribute("data-category");
            const rowSearch = row.getAttribute("data-search") || "";
            const catMatch = activeCat === "ALL" || rowCat === activeCat;
            const queryMatch = !query || rowSearch.includes(query);
            const show = catMatch && queryMatch;
            row.hidden = !show;
            if (show) {
              visible += 1;
            }
          }

          resultsCount.textContent = "Visualizzate " + visible + " di " + totalFamilies + " famiglie";
          emptyState.hidden = visible > 0;
        }

        searchInput.addEventListener("input", applyFilters);

        for (const btn of catButtons) {
          btn.addEventListener("click", function () {
            activeCat = btn.getAttribute("data-cat-filter") || "ALL";
            for (const other of catButtons) {
              other.setAttribute("aria-pressed", other === btn ? "true" : "false");
            }
            applyFilters();
          });
        }

        resetBtn.addEventListener("click", function () {
          searchInput.value = "";
          activeCat = "ALL";
          for (const btn of catButtons) {
            btn.setAttribute("aria-pressed", btn.getAttribute("data-cat-filter") === "ALL" ? "true" : "false");
          }
          applyFilters();
          searchInput.focus();
        });

        sampleInput.addEventListener("input", function () {
          const nextText = sampleInput.value || "Sphinx of black quartz, judge my vow.";
          for (const stage of specimens) {
            stage.textContent = nextText;
          }
        });

        sizeSlider.addEventListener("input", function () {
          const val = sizeSlider.value + "px";
          sizeOutput.textContent = val;
          root.style.setProperty("--specimen-size", val);
        });

        for (const row of rows) {
          const stage = row.querySelector("[data-specimen]");
          const weightBtns = Array.from(row.querySelectorAll(".weight-btn"));
          const varWrap = row.querySelector("[data-var-wrap]");
          const varSlider = row.querySelector("[data-var-slider]");
          const varOut = row.querySelector("[data-var-out]");

          for (const wBtn of weightBtns) {
            wBtn.addEventListener("click", function () {
              for (const b of weightBtns) {
                const active = b === wBtn;
                b.classList.toggle("is-active", active);
                b.setAttribute("aria-pressed", active ? "true" : "false");
              }
              const weight = wBtn.getAttribute("data-weight") || "400";
              const style = wBtn.getAttribute("data-style") || "normal";
              const varMin = wBtn.getAttribute("data-var-min");
              const varMax = wBtn.getAttribute("data-var-max");

              stage.style.fontWeight = weight;
              stage.style.fontStyle = style;

              if (varWrap && varSlider && varOut) {
                if (varMin && varMax) {
                  varWrap.hidden = false;
                  varSlider.min = varMin;
                  varSlider.max = varMax;
                  varSlider.value = weight;
                  varOut.textContent = weight;
                  stage.style.fontVariationSettings = "'wght' " + weight;
                } else {
                  varWrap.hidden = true;
                  stage.style.fontVariationSettings = "";
                }
              }
            });
          }

          if (varSlider && varOut) {
            varSlider.addEventListener("input", function () {
              const val = varSlider.value;
              varOut.textContent = val;
              stage.style.fontWeight = val;
              stage.style.fontVariationSettings = "'wght' " + val;
            });
          }
        }
      }

      document.addEventListener("click", function (event) {
        const themeTrigger = event.target.closest("[data-theme-toggle]");
        if (themeTrigger) {
          toggleColorTheme();
          return;
        }
        const target = event.target.closest("[data-copy]");
        if (!target) {
          return;
        }
        const text = target.getAttribute("data-copy");
        if (!text || !navigator.clipboard) {
          return;
        }
        navigator.clipboard.writeText(text).then(function () {
          const fallbackLabel = target.getAttribute("data-default-label");
          if (fallbackLabel) {
            target.textContent = "Copiato";
            target.classList.add("is-copied");
            setTimeout(function () {
              target.textContent = fallbackLabel;
              target.classList.remove("is-copied");
            }, 1500);
          } else {
            const previous = target.textContent;
            target.textContent = "Copiato";
            setTimeout(function () {
              target.textContent = previous;
            }, 1200);
          }
        });
      });
`;

export function renderCatalogHtml(indexDocument, stylesheetByFamily, password = null) {
  const publicOrigin = indexDocument.source_info.homepage;
  const cleanPassword = typeof password === "string" && password.trim().length > 0 ? password.trim() : null;

  if (!cleanPassword) {
    const bodyMarkup = buildCatalogBodyContent(indexDocument, stylesheetByFamily, false);
    return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Catalogo Font - fonts.cristianobleve.com</title>
  <meta name="description" content="Archivio tipografico personale e indice compatibile con ArtCraft (craft-font-store) su fonts.cristianobleve.com." />
  <link rel="canonical" href="${escapeHtml(publicOrigin)}/" />
  <link rel="stylesheet" href="./all.css" />
  <style>${SHARED_STYLES}</style>
</head>
<body>
${bodyMarkup}
  <script>
    (function () {
      const savedTheme = localStorage.getItem("cb-fonts-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
${CATALOG_CONTROLLER_SCRIPT}
      bindCatalogControls(document);
    })();
  </script>
</body>
</html>
`;
  }

  const protectedBodyMarkup = buildCatalogBodyContent(indexDocument, stylesheetByFamily, true);
  const encryptedEnvelope = encryptCatalogMarkup(protectedBodyMarkup, cleanPassword);
  const serializedEnvelope = JSON.stringify(encryptedEnvelope);

  return `<!DOCTYPE html>
<html lang="it" data-encrypted-catalog="1">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>fonts.cristianobleve.com</title>
  <meta name="robots" content="noindex, nofollow" />
  <link rel="stylesheet" href="./geist/stylesheet.css" />
  <style>${SHARED_STYLES}</style>
</head>
<body>
  <div id="app-mount">
    <div class="shell" id="gate-view">
      <header class="site-header">
        <div class="header-copy">
          <h1 class="site-title">fonts.cristianobleve.com</h1>
          <p class="site-subtitle">Archivio tipografico privato. Gli endpoint diretti CSS e ArtCraft sono attivi.</p>
        </div>
        <div class="header-actions">
          <button type="button" class="action-btn" data-theme-toggle aria-label="Cambia tema colore">Cambia tema</button>
        </div>
      </header>

      <main class="gate-main">
        <div>
          <h2 class="gate-heading">Accesso riservato al catalogo</h2>
          <p class="gate-desc">Inserisci la password per decifrare in locale l'elenco delle famiglie e gli strumenti di anteprima.</p>
        </div>

        <form class="gate-form" id="unlock-form" novalidate>
          <div class="field-group">
            <label class="field-label" for="catalog-password-input">Password</label>
            <input
              type="password"
              id="catalog-password-input"
              class="text-input"
              autocomplete="current-password"
              aria-describedby="unlock-error"
              required
            />
            <p class="gate-error" id="unlock-error" role="alert" hidden></p>
          </div>

          <label class="remember-row" for="remember-session-checkbox">
            <input type="checkbox" id="remember-session-checkbox" checked />
            <span>Mantieni sessione su questo dispositivo</span>
          </label>

          <button type="submit" class="btn-unlock" id="unlock-submit-btn">Sblocca catalogo</button>
        </form>
      </main>
    </div>
  </div>

  <script id="encrypted-catalog-payload" type="application/json">${serializedEnvelope}</script>

  <script>
    (function () {
      const STORAGE_KEY = "cb-fonts-auth-v1";
      const savedTheme = localStorage.getItem("cb-fonts-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        document.documentElement.setAttribute("data-theme", savedTheme);
      }

${CATALOG_CONTROLLER_SCRIPT}

      const appMount = document.getElementById("app-mount");
      const gateTemplateHtml = appMount.innerHTML;
      const payload = JSON.parse(document.getElementById("encrypted-catalog-payload").textContent);

      function b64ToBytes(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
          bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
      }

      function bytesToB64(bytes) {
        let bin = "";
        for (let i = 0; i < bytes.length; i += 1) {
          bin += String.fromCharCode(bytes[i]);
        }
        return btoa(bin);
      }

      function ensureAllFontsStylesheet() {
        if (document.getElementById("all-fonts-stylesheet")) {
          return;
        }
        const link = document.createElement("link");
        link.id = "all-fonts-stylesheet";
        link.rel = "stylesheet";
        link.href = "./all.css";
        document.head.appendChild(link);
      }

      async function deriveAesKeyFromPassword(password) {
        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
          "raw",
          enc.encode(password),
          "PBKDF2",
          false,
          ["deriveKey"]
        );
        return crypto.subtle.deriveKey(
          {
            name: "PBKDF2",
            salt: b64ToBytes(payload.salt),
            iterations: payload.iter,
            hash: "SHA-256",
          },
          keyMaterial,
          { name: "AES-GCM", length: 256 },
          true,
          ["decrypt"]
        );
      }

      async function decryptWithAesKey(aesKey) {
        const decryptedBuffer = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: b64ToBytes(payload.iv) },
          aesKey,
          b64ToBytes(payload.ct)
        );
        return new TextDecoder().decode(decryptedBuffer);
      }

      function mountUnlockedCatalog(htmlMarkup) {
        ensureAllFontsStylesheet();
        appMount.innerHTML = htmlMarkup;
        bindCatalogControls(appMount);
        const lockBtn = document.getElementById("lock-session-btn");
        if (lockBtn) {
          lockBtn.addEventListener("click", function () {
            localStorage.removeItem(STORAGE_KEY);
            sessionStorage.removeItem(STORAGE_KEY);
            appMount.innerHTML = gateTemplateHtml;
            bindGateForm();
          });
        }
      }

      function bindGateForm() {
        const form = document.getElementById("unlock-form");
        const pwdInput = document.getElementById("catalog-password-input");
        const errEl = document.getElementById("unlock-error");
        const rememberCheckbox = document.getElementById("remember-session-checkbox");
        const submitBtn = document.getElementById("unlock-submit-btn");

        if (!form || !pwdInput) {
          return;
        }

        pwdInput.addEventListener("blur", function () {
          if (!pwdInput.value) {
            errEl.textContent = "Inserisci la password per sbloccare il catalogo.";
            errEl.hidden = false;
          }
        });

        pwdInput.addEventListener("input", function () {
          if (pwdInput.value) {
            errEl.hidden = true;
          }
        });

        form.addEventListener("submit", async function (event) {
          event.preventDefault();
          const pwd = pwdInput.value;
          if (!pwd) {
            errEl.textContent = "Inserisci la password per sbloccare il catalogo.";
            errEl.hidden = false;
            pwdInput.focus();
            return;
          }

          errEl.hidden = true;
          submitBtn.disabled = true;
          submitBtn.textContent = "Verifica in corso...";

          try {
            const aesKey = await deriveAesKeyFromPassword(pwd);
            const htmlMarkup = await decryptWithAesKey(aesKey);
            const exportedRaw = new Uint8Array(await crypto.subtle.exportKey("raw", aesKey));
            const record = JSON.stringify({
              salt: payload.salt,
              key: bytesToB64(exportedRaw),
            });

            if (rememberCheckbox.checked) {
              localStorage.setItem(STORAGE_KEY, record);
              sessionStorage.removeItem(STORAGE_KEY);
            } else {
              sessionStorage.setItem(STORAGE_KEY, record);
              localStorage.removeItem(STORAGE_KEY);
            }

            mountUnlockedCatalog(htmlMarkup);
          } catch {
            errEl.textContent = "Password non corretta. Verifica i caratteri inseriti e riprova.";
            errEl.hidden = false;
            submitBtn.disabled = false;
            submitBtn.textContent = "Sblocca catalogo";
            pwdInput.select();
          }
        });

        pwdInput.focus();
      }

      async function tryAutoRestoreSession() {
        const rawSaved = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
        if (!rawSaved) {
          bindGateForm();
          return;
        }
        try {
          const parsed = JSON.parse(rawSaved);
          if (!parsed || parsed.salt !== payload.salt || !parsed.key) {
            localStorage.removeItem(STORAGE_KEY);
            sessionStorage.removeItem(STORAGE_KEY);
            bindGateForm();
            return;
          }
          const aesKey = await crypto.subtle.importKey(
            "raw",
            b64ToBytes(parsed.key),
            { name: "AES-GCM" },
            false,
            ["decrypt"]
          );
          const htmlMarkup = await decryptWithAesKey(aesKey);
          mountUnlockedCatalog(htmlMarkup);
        } catch {
          localStorage.removeItem(STORAGE_KEY);
          sessionStorage.removeItem(STORAGE_KEY);
          bindGateForm();
        }
      }

      tryAutoRestoreSession();
    })();
  </script>
</body>
</html>
`;
}

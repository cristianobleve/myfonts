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

function cssFallbackStack(cat) {
  if (cat === "MONOSPACE") {
    return "monospace";
  }
  if (cat === "SERIF") {
    return "serif";
  }
  return "sans-serif";
}

export function renderCatalogHtml(indexDocument, stylesheetByFamily) {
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
        .map((file, fileIdx) => {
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
            <h2 class="family-title">${escapeHtml(fam.family)}</h2>
            <p class="family-source mono-text">${escapeHtml(stylesheetRel)} - ${escapeHtml(categoryLabel(cat))}</p>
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

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Catalogo Font - fonts.cristianobleve.com</title>
  <meta name="description" content="Archivio tipografico personale e indice compatibile con ArtCraft (craft-font-store) su fonts.cristianobleve.com." />
  <link rel="canonical" href="${escapeHtml(publicOrigin)}/" />
  <link rel="stylesheet" href="./all.css" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #ffffff;
      --bg-subtle: #f4f4f5;
      --bg-active: #18181b;
      --fg: #09090b;
      --fg-muted: #52525b;
      --fg-on-active: #fafafa;
      --border: #e4e4e7;
      --border-strong: #a1a1aa;
      --font-ui: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      --font-mono: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --specimen-size: 40px;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #09090b;
        --bg-subtle: #141417;
        --bg-active: #fafafa;
        --fg: #fafafa;
        --fg-muted: #a1a1aa;
        --fg-on-active: #09090b;
        --border: #27272a;
        --border-strong: #52525b;
      }
    }

    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #09090b;
      --bg-subtle: #141417;
      --bg-active: #fafafa;
      --fg: #fafafa;
      --fg-muted: #a1a1aa;
      --fg-on-active: #09090b;
      --border: #27272a;
      --border-strong: #52525b;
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
      background-color: var(--fg);
      color: var(--bg);
    }

    html {
      background-color: var(--bg);
      color: var(--fg);
      font-family: var(--font-ui);
      font-size: 16px;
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
      outline: 2px solid var(--fg);
      outline-offset: 2px;
    }

    .shell {
      max-width: 1320px;
      margin: 0 auto;
      padding: 0 clamp(16px, 4vw, 48px);
    }

    .site-header {
      padding-top: calc(clamp(28px, 4vw, 52px) + env(safe-area-inset-top));
      padding-bottom: clamp(24px, 3vw, 36px);
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 20px;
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
      font-size: clamp(1.5rem, 2.6vw, 2.25rem);
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.15;
    }

    .site-subtitle {
      margin-top: 8px;
      color: var(--fg-muted);
      font-size: 0.9375rem;
      font-variant-numeric: tabular-nums;
    }

    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }

    .controls-bar {
      position: sticky;
      top: 0;
      z-index: 20;
      background-color: var(--bg);
      border-bottom: 1px solid var(--border);
      padding: 14px 0;
    }

    .controls-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 12px;
      align-items: end;
    }

    @media (min-width: 768px) {
      .controls-grid {
        grid-template-columns: 1fr 1fr;
      }
    }

    @media (min-width: 1120px) {
      .controls-grid {
        grid-template-columns: minmax(220px, 1.2fr) auto minmax(240px, 1.4fr) minmax(180px, 0.8fr);
        gap: 16px;
      }
    }

    .field-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .field-label {
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--fg-muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-variant-numeric: tabular-nums;
    }

    .text-input {
      width: 100%;
      min-height: 44px;
      padding: 8px 12px;
      background-color: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      font-family: var(--font-ui);
      font-size: 0.875rem;
      caret-color: var(--fg);
      transition: border-color 120ms ease;
    }

    .text-input:hover {
      border-color: var(--border-strong);
    }

    .filter-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .filter-tab {
      min-height: 44px;
      padding: 0 12px;
      background-color: transparent;
      color: var(--fg-muted);
      border: 1px solid var(--border);
      border-radius: 4px;
      font-family: var(--font-ui);
      font-size: 0.8125rem;
      font-weight: 500;
      cursor: pointer;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }

    .filter-tab:hover {
      color: var(--fg);
      border-color: var(--border-strong);
    }

    .filter-tab[aria-pressed="true"] {
      background-color: var(--bg-active);
      color: var(--fg-on-active);
      border-color: var(--bg-active);
    }

    .range-input {
      width: 100%;
      min-height: 44px;
      accent-color: var(--fg);
      cursor: pointer;
      background: transparent;
    }

    .catalog-status {
      padding: 14px 0;
      border-bottom: 1px solid var(--border);
      font-size: 0.8125rem;
      color: var(--fg-muted);
      font-variant-numeric: tabular-nums;
    }

    .family-row {
      display: grid;
      grid-template-columns: 1fr;
      gap: 24px;
      padding: clamp(24px, 3.5vw, 40px) 0;
      border-bottom: 1px solid var(--border);
    }

    @media (min-width: 960px) {
      .family-row {
        grid-template-columns: 300px minmax(0, 1fr);
        gap: 40px;
      }
    }

    .family-meta {
      display: flex;
      flex-direction: column;
      gap: 16px;
      align-items: flex-start;
    }

    .family-title {
      font-size: 1.125rem;
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.3;
    }

    .family-source {
      margin-top: 4px;
      font-size: 0.75rem;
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
      min-height: 36px;
      min-width: 44px;
      padding: 4px 10px;
      background-color: transparent;
      color: var(--fg-muted);
      border: 1px solid var(--border);
      border-radius: 4px;
      font-family: var(--font-mono);
      font-size: 0.75rem;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }

    @media (pointer: coarse) {
      .weight-btn {
        min-height: 44px;
      }
    }

    .weight-btn:hover {
      color: var(--fg);
      border-color: var(--border-strong);
    }

    .weight-btn.is-active {
      background-color: var(--bg-active);
      color: var(--fg-on-active);
      border-color: var(--bg-active);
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
      min-height: 44px;
      padding: 0 14px;
      background-color: var(--bg-subtle);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      font-family: var(--font-ui);
      font-size: 0.8125rem;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: border-color 120ms ease, background-color 120ms ease;
    }

    .action-btn:hover {
      border-color: var(--border-strong);
    }

    .action-btn.is-copied {
      background-color: var(--bg-active);
      color: var(--fg-on-active);
      border-color: var(--bg-active);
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
      caret-color: var(--fg);
      border-radius: 2px;
    }

    .files-disclosure {
      border-top: 1px solid var(--border);
      padding-top: 12px;
    }

    .files-summary {
      min-height: 44px;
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
      margin-top: 12px;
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
      min-height: 32px;
      padding: 2px 8px;
      background: var(--bg-subtle);
      color: var(--fg-muted);
      border: 1px solid var(--border);
      border-radius: 3px;
      font-family: var(--font-mono);
      font-size: 0.75rem;
      cursor: pointer;
    }

    .hash-copy-btn:hover {
      color: var(--fg);
      border-color: var(--border-strong);
    }

    .empty-state {
      padding: 56px 0;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 16px;
    }

    .empty-state[hidden],
    .family-row[hidden],
    .var-slider-wrap[hidden] {
      display: none;
    }

    .empty-text {
      color: var(--fg-muted);
      font-size: 0.9375rem;
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0ms !important;
        animation-duration: 0ms !important;
      }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="site-header">
      <div class="header-copy">
        <h1 class="site-title">fonts.cristianobleve.com</h1>
        <p class="site-subtitle">${families.length} famiglie tipografiche attive, ${totalVariants} file indicizzati per web e ArtCraft.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="action-btn" data-copy="@import url('${escapeHtml(publicOrigin)}/all.css');" data-default-label="Copia @import globale">Copia @import globale</button>
        <button type="button" class="action-btn" data-copy="${escapeHtml(publicOrigin)}/index.json" data-default-label="Copia URL index.json">Copia URL index.json</button>
        <button type="button" class="action-btn" id="theme-toggle" aria-label="Cambia tema colore">Cambia tema</button>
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
  </div>

  <script>
    (function () {
      const root = document.documentElement;
      const savedTheme = localStorage.getItem("cb-fonts-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        root.setAttribute("data-theme", savedTheme);
      }

      const themeBtn = document.getElementById("theme-toggle");
      themeBtn.addEventListener("click", function () {
        const current = root.getAttribute("data-theme");
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const isDark = current ? current === "dark" : prefersDark;
        const next = isDark ? "light" : "dark";
        root.setAttribute("data-theme", next);
        localStorage.setItem("cb-fonts-theme", next);
      });

      const searchInput = document.getElementById("search-input");
      const sampleInput = document.getElementById("sample-input");
      const sizeSlider = document.getElementById("size-slider");
      const sizeOutput = document.getElementById("size-output");
      const resultsCount = document.getElementById("results-count");
      const emptyState = document.getElementById("empty-state");
      const resetBtn = document.getElementById("reset-filters-btn");
      const catButtons = Array.from(document.querySelectorAll("[data-cat-filter]"));
      const rows = Array.from(document.querySelectorAll("[data-family-row]"));
      const specimens = Array.from(document.querySelectorAll("[data-specimen]"));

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

      document.addEventListener("click", function (event) {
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
    })();
  </script>
</body>
</html>
`;
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderCatalogHtml } from "./render-catalog.mjs";

const SCRIPT_FILE = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_FILE);
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const ALL_CSS_PATH = path.join(ROOT_DIR, "all.css");
const CNAME_PATH = path.join(ROOT_DIR, "CNAME");
const ENV_PATH = path.join(ROOT_DIR, ".env");
const OUTPUT_PATH = path.join(ROOT_DIR, "index.json");
const CATALOG_HTML_PATH = path.join(ROOT_DIR, "index.html");

const SOURCE_ID = "cristianobleve/myfonts";
const SOURCE_NAME = "Cristiano Bleve Fonts";
const SCHEMA_VERSION = "1.2";

const VALID_SFNT_TAGS = new Set([0x00010000, 0x4f54544f, 0x74727565, 0x74797031]);
const OUTLINE_TABLES = ["glyf", "CFF ", "CFF2", "VARC"];
const LICENSE_CANDIDATES = ["OFL.txt", "LICENSE.txt", "LICENSE"];

function fail(message) {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Strips control and bidi formatting characters rejected by craft-font-store check_str.
export function sanitizeMetadataString(value, collapseWhitespace = false) {
  let out = value.replace(
    /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    collapseWhitespace ? " " : ""
  );
  if (collapseWhitespace) {
    out = out.replace(/\s+/g, " ");
  }
  return out.trim().slice(0, 1024);
}

// Matches craft-font-store source::slug for collision validation.
function toStoreSlug(input) {
  let out = "";
  for (const ch of input) {
    if (/^[A-Za-z0-9]$/.test(ch)) {
      out += ch.toLowerCase();
    } else if (out.length > 0 && !out.endsWith("-")) {
      out += "-";
    }
  }
  out = out.slice(0, 64).replace(/-+$/g, "");
  if (out.length === 0) {
    return crypto.createHash("sha256").update(input, "utf8").digest("hex").slice(0, 16);
  }
  return out;
}

// Matches craft-font-store source::encode_path for public HTTPS URLs.
function encodeUrlPath(relPath) {
  const bytes = Buffer.from(relPath, "utf8");
  let out = "";
  for (const b of bytes) {
    const isUnreserved =
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      b === 0x2d ||
      b === 0x2e ||
      b === 0x5f ||
      b === 0x7e ||
      b === 0x2f;
    if (isUnreserved) {
      out += String.fromCharCode(b);
    } else {
      out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return out;
}

function validateSafeRelPath(relPath, contextLabel) {
  if (!relPath || relPath.length > 1024 || relPath.includes("\\")) {
    fail(`Unsafe relative path "${relPath}" in ${contextLabel}.`);
  }
  const segments = relPath.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    fail(`Invalid path segment in "${relPath}" (${contextLabel}).`);
  }
  const fileName = segments[segments.length - 1];
  if (
    fileName.length === 0 ||
    fileName.length > 200 ||
    fileName.startsWith(".") ||
    fileName.endsWith(".") ||
    !/^[A-Za-z0-9_\-[\],.+]+$/.test(fileName)
  ) {
    fail(`Unsafe font file name "${fileName}" in ${contextLabel}.`);
  }
}

function stripCssComments(cssText, filePath) {
  let out = "";
  let i = 0;
  let quote = null;
  while (i < cssText.length) {
    const ch = cssText[i];
    const next = cssText[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < cssText.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = cssText.indexOf("*/", i + 2);
      if (end === -1) {
        fail(`Unclosed CSS comment in ${path.relative(ROOT_DIR, filePath)}.`);
      }
      i = end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  if (quote) {
    fail(`Unclosed string literal in ${path.relative(ROOT_DIR, filePath)}.`);
  }
  return out;
}

function parseAllCssImports(allCssPath) {
  if (!fs.existsSync(allCssPath)) {
    fail(`Missing root stylesheet: ${allCssPath}`);
  }
  const raw = fs.readFileSync(allCssPath, "utf8");
  const cleaned = stripCssComments(raw, allCssPath).trim();
  if (!cleaned) {
    fail("all.css is empty after removing comments.");
  }

  const statements = cleaned
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (!cleaned.endsWith(";")) {
    fail("Malformed all.css: missing trailing semicolon on @import rule.");
  }

  const seen = new Set();
  const imports = [];

  for (const stmt of statements) {
    const match = stmt.match(
      /^@import\s+(?:url\(\s*(?:'([^']+)'|"([^"]+)"|([^'")\s]+))\s*\)|'([^']+)'|"([^"]+)")$/i
    );
    if (!match) {
      fail(`Malformed @import statement in all.css: "${stmt}"`);
    }
    const rawTarget = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "").trim();
    if (!rawTarget) {
      fail(`Empty @import target in all.css: "${stmt}"`);
    }
    const normalized = rawTarget.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!seen.has(normalized)) {
      seen.add(normalized);
      imports.push(normalized);
    }
  }

  if (imports.length === 0) {
    fail("No @import rules found in all.css.");
  }

  return imports;
}

function splitCssDeclarations(blockBody, contextLabel) {
  const declarations = [];
  let current = "";
  let quote = null;
  let parenDepth = 0;

  for (let i = 0; i < blockBody.length; i += 1) {
    const ch = blockBody[i];
    if (quote) {
      current += ch;
      if (ch === "\\" && i + 1 < blockBody.length) {
        current += blockBody[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) {
        fail(`Unbalanced parentheses in ${contextLabel}.`);
      }
      current += ch;
      continue;
    }
    if (ch === ";" && parenDepth === 0) {
      if (current.trim().length > 0) {
        declarations.push(current.trim());
      }
      current = "";
      continue;
    }
    current += ch;
  }

  if (quote || parenDepth !== 0) {
    fail(`Malformed CSS declaration inside ${contextLabel}.`);
  }
  if (current.trim().length > 0) {
    declarations.push(current.trim());
  }

  return declarations.map((decl) => {
    const colonIndex = decl.indexOf(":");
    if (colonIndex <= 0) {
      fail(`Invalid CSS declaration "${decl}" in ${contextLabel}.`);
    }
    return {
      prop: decl.slice(0, colonIndex).trim().toLowerCase(),
      value: decl.slice(colonIndex + 1).trim(),
    };
  });
}

function parseFontFaceBlocks(cssPath) {
  const relCss = path.relative(ROOT_DIR, cssPath).replace(/\\/g, "/");
  if (!fs.existsSync(cssPath) || !fs.statSync(cssPath).isFile()) {
    fail(`Referenced stylesheet does not exist on disk: ${relCss}`);
  }
  const raw = fs.readFileSync(cssPath, "utf8");
  const cleaned = stripCssComments(raw, cssPath);

  const blocks = [];
  let pos = 0;
  while (pos < cleaned.length) {
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) {
      pos += 1;
    }
    if (pos >= cleaned.length) {
      break;
    }
    const rest = cleaned.slice(pos);
    const headerMatch = rest.match(/^@font-face\s*\{/i);
    if (!headerMatch) {
      fail(`Unexpected CSS rule in ${relCss} near "${rest.slice(0, 60).replace(/\s+/g, " ")}"`);
    }
    const bodyStart = pos + headerMatch[0].length;
    let cursor = bodyStart;
    let depth = 1;
    let quote = null;
    while (cursor < cleaned.length && depth > 0) {
      const ch = cleaned[cursor];
      if (quote) {
        if (ch === "\\" && cursor + 1 < cleaned.length) {
          cursor += 2;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        cursor += 1;
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        cursor += 1;
        continue;
      }
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
      }
      cursor += 1;
    }
    if (depth !== 0) {
      fail(`Unclosed @font-face block in ${relCss}.`);
    }
    const body = cleaned.slice(bodyStart, cursor - 1);
    blocks.push(body);
    pos = cursor;
  }

  if (blocks.length === 0) {
    fail(`No @font-face blocks found in ${relCss}.`);
  }

  return blocks;
}

function unquoteCssString(rawValue, contextLabel) {
  const trimmed = rawValue.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.includes("'") || trimmed.includes('"')) {
    fail(`Malformed quoted value "${rawValue}" in ${contextLabel}.`);
  }
  return trimmed;
}

function normalizeFontWeight(rawWeight, contextLabel) {
  if (!rawWeight) {
    return { weight: 400, cssAxisRange: null };
  }
  const lower = rawWeight.trim().toLowerCase();
  if (lower === "normal") {
    return { weight: 400, cssAxisRange: null };
  }
  if (lower === "bold") {
    return { weight: 700, cssAxisRange: null };
  }
  if (/^\d+$/.test(lower)) {
    const parsed = Number.parseInt(lower, 10);
    if (parsed < 1 || parsed > 1000) {
      fail(`Out-of-range font-weight "${rawWeight}" in ${contextLabel}.`);
    }
    return { weight: parsed, cssAxisRange: null };
  }
  const rangeMatch = lower.match(/^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/);
  if (rangeMatch) {
    const min = Number.parseFloat(rangeMatch[1]);
    const max = Number.parseFloat(rangeMatch[2]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 1 || max > 1000 || min > max) {
      fail(`Invalid variable font-weight range "${rawWeight}" in ${contextLabel}.`);
    }
    const defaultWeight = min <= 400 && 400 <= max ? 400 : Math.round(min);
    return { weight: defaultWeight, cssAxisRange: { min, max } };
  }
  fail(`Unsupported font-weight "${rawWeight}" in ${contextLabel}.`);
}

function normalizeFontStyle(rawStyle, contextLabel) {
  if (!rawStyle) {
    return "normal";
  }
  const lower = rawStyle.trim().toLowerCase();
  if (lower === "normal") {
    return "normal";
  }
  if (lower === "italic" || lower === "oblique" || lower.startsWith("oblique ")) {
    return "italic";
  }
  fail(`Unsupported font-style "${rawStyle}" in ${contextLabel}.`);
}

function extractFontAssetUrl(srcValues, contextLabel) {
  const candidates = [];
  const combined = srcValues.join(", ");
  const urlRegex = /url\(\s*(?:'([^']+)'|"([^"]+)"|([^'")\s]+))\s*\)/gi;
  for (const match of combined.matchAll(urlRegex)) {
    const rawUrl = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!rawUrl) {
      continue;
    }
    const cleanUrl = rawUrl.split(/[?#]/)[0];
    candidates.push(cleanUrl);
  }
  if (candidates.length === 0) {
    fail(`Missing url() inside src declaration in ${contextLabel}.`);
  }
  const ttfUrl = candidates.find((u) => /\.ttf$/i.test(u));
  if (ttfUrl) {
    return ttfUrl;
  }
  const otfUrl = candidates.find((u) => /\.otf$/i.test(u));
  if (otfUrl) {
    return otfUrl;
  }
  fail(`No .ttf or .otf source found in ${contextLabel}.`);
}

function resolveFontPath(assetUrl, cssFilePath, publicOrigin, contextLabel) {
  const originPrefix = `${publicOrigin}/`;
  let relCandidate = null;

  if (assetUrl.startsWith(originPrefix)) {
    const rawRel = assetUrl.slice(originPrefix.length);
    try {
      relCandidate = decodeURIComponent(rawRel).replace(/^\/+/, "");
    } catch {
      fail(`Malformed percent-encoding in URL "${assetUrl}" (${contextLabel}).`);
    }
    const absPath = path.resolve(ROOT_DIR, relCandidate);
    if (!absPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      fail(`Font file missing on disk for URL "${assetUrl}" (resolved as ${relCandidate}) in ${contextLabel}.`);
    }
    validateSafeRelPath(relCandidate, contextLabel);
    return { relPath: relCandidate, absPath };
  }

  if (/^https?:\/\//i.test(assetUrl)) {
    fail(`External origin URL "${assetUrl}" is not mapped to ${publicOrigin} (${contextLabel}).`);
  }

  let decodedRel;
  try {
    decodedRel = decodeURIComponent(assetUrl).replace(/\\/g, "/");
  } catch {
    fail(`Malformed relative URL "${assetUrl}" (${contextLabel}).`);
  }

  if (decodedRel.startsWith("/")) {
    const rootRel = decodedRel.replace(/^\/+/, "");
    const absRoot = path.resolve(ROOT_DIR, rootRel);
    if (absRoot.startsWith(ROOT_DIR + path.sep) && fs.existsSync(absRoot) && fs.statSync(absRoot).isFile()) {
      validateSafeRelPath(rootRel, contextLabel);
      return { relPath: rootRel, absPath: absRoot };
    }
    fail(`Font file missing on disk: ${rootRel} (${contextLabel}).`);
  }

  const cssDir = path.dirname(cssFilePath);
  const relCssDir = path.relative(ROOT_DIR, cssDir).replace(/\\/g, "/");
  const directRel = path.posix.normalize(path.posix.join(relCssDir, decodedRel));
  const directAbs = path.resolve(ROOT_DIR, directRel);

  if (directAbs.startsWith(ROOT_DIR + path.sep) && fs.existsSync(directAbs) && fs.statSync(directAbs).isFile()) {
    validateSafeRelPath(directRel, contextLabel);
    return { relPath: directRel, absPath: directAbs };
  }

  // Fallback for stylesheets whose relative src already includes the folder prefix (matter, scenepro).
  const rootFallbackRel = path.posix.normalize(decodedRel);
  const rootFallbackAbs = path.resolve(ROOT_DIR, rootFallbackRel);
  if (
    rootFallbackRel.startsWith(`${relCssDir}/`) &&
    rootFallbackAbs.startsWith(ROOT_DIR + path.sep) &&
    fs.existsSync(rootFallbackAbs) &&
    fs.statSync(rootFallbackAbs).isFile()
  ) {
    validateSafeRelPath(rootFallbackRel, contextLabel);
    return { relPath: rootFallbackRel, absPath: rootFallbackAbs };
  }

  fail(`Font file missing on disk for "${assetUrl}" referenced in ${contextLabel}.`);
}

function roundFixed16(rawFixed) {
  return Math.round((rawFixed / 65536) * 1000) / 1000;
}

function decodeUtf16Be(slice) {
  let out = "";
  for (let i = 0; i + 1 < slice.length; i += 2) {
    out += String.fromCharCode(slice.readUInt16BE(i));
  }
  return out;
}

export function parseSfntMetadata(buffer, relPath, onError = fail) {
  if (buffer.length < 12) {
    return onError(`Corrupted or truncated font file: ${relPath}`);
  }
  const magicTag = buffer.toString("ascii", 0, 4);
  if (magicTag === "ttcf") {
    return onError(`Font collection (.ttc/.otc) is not supported for single-face entries: ${relPath}`);
  }
  const sfntVersion = buffer.readUInt32BE(0);
  if (!VALID_SFNT_TAGS.has(sfntVersion)) {
    return onError(`Invalid OpenType/TrueType header in ${relPath}.`);
  }

  const numTables = buffer.readUInt16BE(4);
  if (buffer.length < 12 + numTables * 16) {
    return onError(`Truncated SFNT table directory in ${relPath}.`);
  }

  const tables = new Map();
  for (let i = 0; i < numTables; i += 1) {
    const recOffset = 12 + i * 16;
    const tag = buffer.toString("ascii", recOffset, recOffset + 4);
    const offset = buffer.readUInt32BE(recOffset + 8);
    const length = buffer.readUInt32BE(recOffset + 12);
    if (offset + length > buffer.length) {
      return onError(`Out-of-bounds SFNT table "${tag}" in ${relPath}.`);
    }
    tables.set(tag, { offset, length });
  }

  if (!tables.has("name") || !OUTLINE_TABLES.some((tag) => tables.has(tag))) {
    return onError(`Font file lacks required name or glyph outline tables: ${relPath}`);
  }

  const nameStrings = new Map();
  const nameTable = tables.get("name");
  if (nameTable && nameTable.length >= 6) {
    const base = nameTable.offset;
    const count = buffer.readUInt16BE(base + 2);
    const storageOffset = base + buffer.readUInt16BE(base + 4);
    const maxRecords = Math.min(count, Math.floor((nameTable.length - 6) / 12));

    for (let i = 0; i < maxRecords; i += 1) {
      const r = base + 6 + i * 12;
      const platformId = buffer.readUInt16BE(r);
      const encodingId = buffer.readUInt16BE(r + 2);
      const languageId = buffer.readUInt16BE(r + 4);
      const nameId = buffer.readUInt16BE(r + 6);
      const length = buffer.readUInt16BE(r + 8);
      const strOffset = storageOffset + buffer.readUInt16BE(r + 10);

      if (strOffset + length > nameTable.offset + nameTable.length) {
        continue;
      }

      let decoded = null;
      let priority = 0;
      if (platformId === 3 && (encodingId === 1 || encodingId === 10)) {
        decoded = decodeUtf16Be(buffer.subarray(strOffset, strOffset + length));
        priority = languageId === 0x0409 ? 3 : 2;
      } else if (platformId === 0) {
        decoded = decodeUtf16Be(buffer.subarray(strOffset, strOffset + length));
        priority = 2;
      } else if (platformId === 1 && encodingId === 0) {
        decoded = buffer.toString("latin1", strOffset, strOffset + length);
        priority = 1;
      }

      if (decoded !== null) {
        const cleaned = sanitizeMetadataString(decoded, nameId === 0 || nameId === 9);
        if (cleaned.length > 0) {
          const prev = nameStrings.get(nameId);
          if (!prev || priority > prev.priority) {
            nameStrings.set(nameId, { value: cleaned, priority });
          }
        }
      }
    }
  }

  const getName = (id) => nameStrings.get(id)?.value ?? null;

  let os2Weight = 400;
  let os2Italic = false;
  const os2Table = tables.get("OS/2");
  if (os2Table && os2Table.length >= 64) {
    const rawWeight = buffer.readUInt16BE(os2Table.offset + 4);
    if (rawWeight === 250) {
      os2Weight = 100;
    } else if (rawWeight === 275) {
      os2Weight = 200;
    } else if (rawWeight >= 1 && rawWeight <= 1000) {
      os2Weight = rawWeight;
    }
    const fsSelection = buffer.readUInt16BE(os2Table.offset + 62);
    os2Italic = (fsSelection & 0x01) !== 0 || (fsSelection & 0x200) !== 0;
  } else if (tables.has("head") && tables.get("head").length >= 46) {
    const macStyle = buffer.readUInt16BE(tables.get("head").offset + 44);
    if ((macStyle & 0x01) !== 0) {
      os2Weight = 700;
    }
    os2Italic = (macStyle & 0x02) !== 0;
  }

  let isFixedPitch = false;
  const postTable = tables.get("post");
  if (postTable && postTable.length >= 16) {
    isFixedPitch = buffer.readUInt32BE(postTable.offset + 12) !== 0;
  }

  const axes = [];
  const instances = [];
  const postscriptSet = new Set();

  const basePsName = getName(6);
  if (basePsName) {
    postscriptSet.add(basePsName);
  }

  let defaultWght = null;
  const fvarTable = tables.get("fvar");
  if (fvarTable && fvarTable.length >= 16) {
    const base = fvarTable.offset;
    const axesOffset = base + buffer.readUInt16BE(base + 4);
    const axisCount = buffer.readUInt16BE(base + 8);
    const axisSize = buffer.readUInt16BE(base + 10);
    const instanceCount = buffer.readUInt16BE(base + 12);
    const instanceSize = buffer.readUInt16BE(base + 14);

    for (let i = 0; i < axisCount; i += 1) {
      const a = axesOffset + i * axisSize;
      if (a + 20 > fvarTable.offset + fvarTable.length) {
        break;
      }
      const tag = buffer.toString("ascii", a, a + 4);
      const min = roundFixed16(buffer.readInt32BE(a + 4));
      const def = roundFixed16(buffer.readInt32BE(a + 8));
      const max = roundFixed16(buffer.readInt32BE(a + 12));
      if (/^[\x20-\x7e]{4}$/.test(tag) && Number.isFinite(min) && Number.isFinite(max) && min <= max) {
        axes.push({ tag, min, max });
        if (tag === "wght" && def >= 1 && def <= 1000) {
          defaultWght = Math.round(def);
        }
      }
    }

    if (axes.length > 0 && axes.length === axisCount) {
      const instancesStart = axesOffset + axisCount * axisSize;
      const hasPostScriptId = instanceSize >= 4 + axisCount * 4 + 2;

      for (let i = 0; i < instanceCount; i += 1) {
        const p = instancesStart + i * instanceSize;
        if (p + 4 + axisCount * 4 > fvarTable.offset + fvarTable.length) {
          break;
        }
        const subfamilyNameId = buffer.readUInt16BE(p);
        const instName = getName(subfamilyNameId);
        const coordinates = {};
        let coordsValid = true;

        for (let j = 0; j < axisCount; j += 1) {
          const val = roundFixed16(buffer.readInt32BE(p + 4 + j * 4));
          const axis = axes[j];
          const clamped =
            val >= axis.min - 0.01 && val <= axis.max + 0.01
              ? Math.min(axis.max, Math.max(axis.min, val))
              : null;
          if (clamped === null || !Number.isFinite(clamped)) {
            coordsValid = false;
            break;
          }
          coordinates[axis.tag] = clamped;
        }

        if (instName && coordsValid) {
          instances.push({ name: instName, coordinates });
        }

        if (hasPostScriptId && p + 4 + axisCount * 4 + 2 <= fvarTable.offset + fvarTable.length) {
          const psNameId = buffer.readUInt16BE(p + 4 + axisCount * 4);
          if (psNameId !== 0 && psNameId !== 0xffff) {
            const instPsName = getName(psNameId);
            if (instPsName) {
              postscriptSet.add(instPsName);
            }
          }
        }
      }
    }
  }

  return {
    familyName: getName(16) ?? getName(1) ?? "",
    subfamilyName: getName(17) ?? getName(2) ?? "Regular",
    designer: getName(9) ?? "",
    copyright: getName(0),
    os2Weight,
    os2Italic,
    isFixedPitch,
    axes,
    defaultWght,
    instances,
    postscript: [...postscriptSet],
  };
}

export function inferCategory(familyName, isFixedPitch) {
  if (isFixedPitch || /\b(mono|code|fono)\b/i.test(familyName)) {
    return "MONOSPACE";
  }
  if (/\b(pixel|titling|digital)\b/i.test(familyName)) {
    return "DISPLAY";
  }
  return "SANS_SERIF";
}

export function readCatalogPassword() {
  if (typeof process.env.CATALOG_PASSWORD === "string" && process.env.CATALOG_PASSWORD.trim().length > 0) {
    return process.env.CATALOG_PASSWORD.trim();
  }
  if (!fs.existsSync(ENV_PATH)) {
    return null;
  }
  const rawEnv = fs.readFileSync(ENV_PATH, "utf8");
  for (const rawLine of rawEnv.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    if (key !== "CATALOG_PASSWORD") {
      continue;
    }
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    return val.trim().length > 0 ? val.trim() : null;
  }
  return null;
}

function readPublicOrigin() {
  if (fs.existsSync(CNAME_PATH)) {
    const domain = fs.readFileSync(CNAME_PATH, "utf8").trim().toLowerCase();
    if (domain && /^[a-z0-9.-]+$/.test(domain)) {
      return `https://${domain}`;
    }
  }
  return "https://fonts.cristianobleve.com";
}

function inspectFileCached(absPath, relPath, cache) {
  const cached = cache.get(relPath);
  if (cached) {
    return cached;
  }
  const stat = fs.statSync(absPath);
  if (stat.size === 0) {
    fail(`Font file is empty (0 bytes): ${relPath}`);
  }
  const buffer = fs.readFileSync(absPath);
  if (buffer.length !== stat.size) {
    fail(`File size mismatch while reading ${relPath}.`);
  }
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex").toLowerCase();
  const sfnt = parseSfntMetadata(buffer, relPath);
  const info = {
    size: stat.size,
    sha256,
    sfnt,
  };
  cache.set(relPath, info);
  return info;
}

function detectFolderLicense(cssFilePath, licenseCache) {
  const cssDir = path.dirname(cssFilePath);
  const relDir = path.relative(ROOT_DIR, cssDir).replace(/\\/g, "/");
  if (licenseCache.has(relDir)) {
    return licenseCache.get(relDir);
  }
  for (const candidate of LICENSE_CANDIDATES) {
    const absLic = path.join(cssDir, candidate);
    if (fs.existsSync(absLic) && fs.statSync(absLic).isFile()) {
      const stat = fs.statSync(absLic);
      if (stat.size > 0 && stat.size <= 1024 * 1024) {
        const relLic = path.posix.join(relDir, candidate);
        validateSafeRelPath(relLic, relDir);
        const sha256 = crypto
          .createHash("sha256")
          .update(fs.readFileSync(absLic))
          .digest("hex")
          .toLowerCase();
        const result = {
          path: relLic,
          size: stat.size,
          sha256,
        };
        licenseCache.set(relDir, result);
        return result;
      }
    }
  }
  licenseCache.set(relDir, null);
  return null;
}

export function buildIndexArtifacts(options = {}) {
  const publicOrigin = readPublicOrigin();
  const imports = parseAllCssImports(ALL_CSS_PATH);
  const fileCache = new Map();
  const licenseCache = new Map();
  const familiesByKey = new Map();
  const stylesheetByFamily = new Map();

  for (const relImport of imports) {
    const cssPath = path.resolve(ROOT_DIR, relImport);
    if (!cssPath.startsWith(ROOT_DIR + path.sep)) {
      fail(`Stylesheet @import escapes repository root: ${relImport}`);
    }
    const blocks = parseFontFaceBlocks(cssPath);
    const folderLicense = detectFolderLicense(cssPath, licenseCache);

    blocks.forEach((body, idx) => {
      const contextLabel = `${relImport} (@font-face #${idx + 1})`;
      const decls = splitCssDeclarations(body, contextLabel);

      let rawFamily = null;
      let rawWeight = null;
      let rawStyle = null;
      const srcValues = [];

      for (const { prop, value } of decls) {
        if (prop === "font-family") {
          rawFamily = value;
        } else if (prop === "font-weight") {
          rawWeight = value;
        } else if (prop === "font-style") {
          rawStyle = value;
        } else if (prop === "src") {
          srcValues.push(value);
        }
      }

      if (!rawFamily) {
        fail(`Missing font-family in ${contextLabel}.`);
      }
      if (srcValues.length === 0) {
        fail(`Missing src in ${contextLabel}.`);
      }

      const familyName = sanitizeMetadataString(unquoteCssString(rawFamily, contextLabel));
      if (!familyName) {
        fail(`Empty font-family in ${contextLabel}.`);
      }

      const { weight: cssWeight, cssAxisRange } = normalizeFontWeight(rawWeight, contextLabel);
      const style = normalizeFontStyle(rawStyle, contextLabel);
      const assetUrl = extractFontAssetUrl(srcValues, contextLabel);
      const { relPath, absPath } = resolveFontPath(assetUrl, cssPath, publicOrigin, contextLabel);
      const fileInfo = inspectFileCached(absPath, relPath, fileCache);

      const axes = fileInfo.sfnt.axes.map((axis) => ({ ...axis }));
      if (cssAxisRange && !axes.some((axis) => axis.tag === "wght")) {
        axes.push({ tag: "wght", min: cssAxisRange.min, max: cssAxisRange.max });
      }

      const resolvedWeight =
        axes.some((axis) => axis.tag === "wght") && fileInfo.sfnt.defaultWght !== null
          ? fileInfo.sfnt.defaultWght
          : cssWeight;

      const publicUrl = `${publicOrigin}/${encodeUrlPath(relPath)}`;

      const variantEntry = {
        path: relPath,
        url: publicUrl,
        size: fileInfo.size,
        sha256: fileInfo.sha256,
        style,
        weight: resolvedWeight,
        width: 100,
        axes,
        postscript: fileInfo.sfnt.postscript,
      };

      if (axes.length > 0 && fileInfo.sfnt.instances.length > 0) {
        variantEntry.instances = fileInfo.sfnt.instances;
      }

      const familyKey = familyName.toLowerCase();
      let group = familiesByKey.get(familyKey);
      if (!group) {
        group = {
          family: familyName,
          designer: fileInfo.sfnt.designer,
          copyright: fileInfo.sfnt.copyright,
          isFixedPitch: fileInfo.sfnt.isFixedPitch,
          licenseFile: folderLicense,
          filesByBasename: new Map(),
        };
        familiesByKey.set(familyKey, group);
        stylesheetByFamily.set(familyName, relImport);
      } else if (group.family !== familyName) {
        fail(`Inconsistent font-family casing: "${group.family}" vs "${familyName}" (${contextLabel}).`);
      } else {
        if (!group.designer && fileInfo.sfnt.designer) {
          group.designer = fileInfo.sfnt.designer;
        }
        if (!group.copyright && fileInfo.sfnt.copyright) {
          group.copyright = fileInfo.sfnt.copyright;
        }
        if (fileInfo.sfnt.isFixedPitch) {
          group.isFixedPitch = true;
        }
        if (!group.licenseFile && folderLicense) {
          group.licenseFile = folderLicense;
        }
      }

      const basenameKey = path.posix.basename(relPath).toLowerCase();
      const existing = group.filesByBasename.get(basenameKey);
      if (existing) {
        if (existing.sha256 === variantEntry.sha256 && existing.path === variantEntry.path) {
          return;
        }
        fail(
          `Duplicate font file basename "${path.posix.basename(relPath)}" in family "${familyName}" (${contextLabel}).`
        );
      }
      group.filesByBasename.set(basenameKey, variantEntry);
    });
  }

  const sortedGroups = [...familiesByKey.values()].sort((a, b) => {
    const lowerCmp = compareStrings(a.family.toLowerCase(), b.family.toLowerCase());
    return lowerCmp !== 0 ? lowerCmp : compareStrings(a.family, b.family);
  });

  const usedSlugs = new Map();
  const families = sortedGroups.map((group) => {
    const slug = toStoreSlug(group.family);
    if (usedSlugs.has(slug)) {
      fail(`Store folder slug collision ("${slug}") between "${usedSlugs.get(slug)}" and "${group.family}".`);
    }
    usedSlugs.set(slug, group.family);

    const files = [...group.filesByBasename.values()].sort((a, b) => {
      if (a.weight !== b.weight) {
        return a.weight - b.weight;
      }
      const styleOrderA = a.style === "italic" ? 1 : 0;
      const styleOrderB = b.style === "italic" ? 1 : 0;
      if (styleOrderA !== styleOrderB) {
        return styleOrderA - styleOrderB;
      }
      return compareStrings(a.path, b.path);
    });

    const familyRecord = {
      family: group.family,
      source: SOURCE_ID,
      designer: group.designer,
      categories: [inferCategory(group.family, group.isFixedPitch)],
      subsets: ["latin"],
      languages: [0, 1],
      scripts: ["Latn"],
      // craft-font-store filters out any family whose license is not in [OFL, APACHE2, UFL].
      license: "OFL",
      license_path: null,
      license_file: group.licenseFile,
      sample_script: "Latn",
    };

    if (group.copyright) {
      familyRecord.copyright = group.copyright;
    }

    familyRecord.files = files;
    return familyRecord;
  });

  // Deterministic 40-hex commit digest derived from the canonical family entries.
  const contentCommit = crypto
    .createHash("sha256")
    .update(JSON.stringify(families), "utf8")
    .digest("hex")
    .toLowerCase()
    .slice(0, 40);

  const indexDocument = {
    schema: 1,
    version: SCHEMA_VERSION,
    source: SOURCE_ID,
    commit: contentCommit,
    base_url: `${publicOrigin}/`,
    source_info: {
      id: SOURCE_ID,
      name: SOURCE_NAME,
      homepage: publicOrigin,
      curated: false,
      file_urls: [`${publicOrigin}/{path}`],
    },
    languages: [
      {
        id: "en_Latn",
        name: "English",
        autonym: "English",
        script: "Latn",
        population: 0,
        historical: false,
      },
      {
        id: "it_Latn",
        name: "Italian",
        autonym: "Italiano",
        script: "Latn",
        population: 0,
        historical: false,
      },
    ],
    scripts: [
      {
        id: "Latn",
        name: "Latin",
      },
    ],
    samples: {
      Latn: {
        text: "The quick brown fox jumps over the lazy dog",
        method: "exemplar",
        language: "en_Latn",
      },
    },
    families,
  };

  const serialized = `${JSON.stringify(indexDocument, null, 2)}\n`;
  fs.writeFileSync(OUTPUT_PATH, serialized, "utf8");

  const catalogPassword =
    options.catalogPassword !== undefined ? options.catalogPassword : readCatalogPassword();

  const existingEncrypted =
    fs.existsSync(CATALOG_HTML_PATH) &&
    fs.readFileSync(CATALOG_HTML_PATH, "utf8").includes('data-encrypted-catalog="1"');

  let encrypted = false;
  let preservedExistingHtml = false;

  if (!catalogPassword && existingEncrypted && !options.allowUnprotect) {
    // Prevent accidental exposure if CATALOG_PASSWORD is missing in CI or shell.
    preservedExistingHtml = true;
    encrypted = true;
  } else {
    const catalogHtml = renderCatalogHtml(indexDocument, stylesheetByFamily, catalogPassword);
    fs.writeFileSync(CATALOG_HTML_PATH, catalogHtml, "utf8");
    encrypted = Boolean(catalogPassword);
  }

  const totalVariants = families.reduce((acc, fam) => acc + fam.files.length, 0);
  return {
    familiesCount: families.length,
    variantsCount: totalVariants,
    commit: contentCommit,
    encrypted,
    preservedExistingHtml,
    indexDocument,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_FILE) {
  const result = buildIndexArtifacts();
  const modeLabel = result.preservedExistingHtml
    ? "preserved existing AES-256-GCM index.html (set CATALOG_PASSWORD to update catalog HTML)"
    : result.encrypted
      ? "encrypted AES-256-GCM index.html"
      : "public index.html";
  process.stdout.write(
    `Generated index.json and ${modeLabel}: ${result.familiesCount} families, ${result.variantsCount} font variants (commit ${result.commit}).\n`
  );
}

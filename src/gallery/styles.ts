import { GALLERY_CLASS } from "./dom-hooks.js";
import { GALLERY_COLUMNS_HOST } from "../ui/gallery-preview.js";
import { WORKBENCH_THEME_CSS } from "../workbench/styles.js";

const COLLAPSED_GALLERY_SIDES =
  `.${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed}:has(> .${GALLERY_CLASS.detailsCollapsed})`;

// A column preview shares the gallery host's palette instead of starting another theme.
const inheritedTheme = [...new Set([...WORKBENCH_THEME_CSS.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))]
  .map((name) => `${name}:inherit;`)
  .join("");

/** Scoped sidebar and floating details presentation for the metadata gallery. */
export const galleryStyles =
  WORKBENCH_THEME_CSS +
  `
:host {
  display: block;
  position: relative;
  height: 100%;
  min-height: 650px;
  font-size: 16px;
  color: var(--text);
  letter-spacing: 0.01em;
}
* {
  box-sizing: border-box;
}
[hidden] {
  display: none !important;
}
.${GALLERY_CLASS.layout} {
  position: relative;
  display: grid;
  grid-template-columns: 256px minmax(0, 1fr);
  height: 100%;
  min-height: 650px;
}
.${GALLERY_CLASS.cases} {
  grid-column: 1;
  grid-row: 1;
  position: relative;
  z-index: 35;
  overflow: auto;
  margin: 0 0.35rem;
  padding: 0.35rem;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: var(--radius-md);
  background: var(--panel-shell-bg-dense);
  box-shadow: var(--shadow-md);
  scrollbar-width: none;
}
.${GALLERY_CLASS.cases} > h2 {
  font-size: 0.9rem;
  font-weight: 700;
  margin: 0 0 0.25rem;
}
.${GALLERY_CLASS.cases} > input {
  width: 100%;
  min-height: 1.25rem;
  padding: 0.2rem 0.35rem;
  font-size: 0.72rem;
  margin-bottom: 0.3rem;
}
.${GALLERY_CLASS.cases} h3 {
  margin: 0.45rem 0 0.2rem;
  font-size: 0.78rem;
}
.${GALLERY_CLASS.cases} > button {
  display: block;
  width: 100%;
  min-height: 1.5rem;
  padding: 0.2rem 0.35rem;
  margin: 0.2rem 0 0;
  border: 1px solid var(--soft-surface-border);
  background: var(--soft-surface-bg);
  color: var(--muted);
  font-size: 0.72rem;
  line-height: 1.1;
  text-align: left;
}
.${GALLERY_CLASS.cases} > button:hover {
  border-color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 12%, var(--soft-surface-bg));
  color: var(--text);
}
.${GALLERY_CLASS.cases} > button[aria-current="true"] {
  border-color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 20%, var(--soft-surface-bg));
  color: var(--text);
}
.${GALLERY_CLASS.preview} {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}
.${GALLERY_CLASS.collapse} {
  position: absolute;
  top: 2px;
  left: 230px;
  z-index: 80;
  width: 18px;
  min-height: 20px;
  padding: 0;
  opacity: 0;
}
.${GALLERY_CLASS.collapse}:hover,
.${GALLERY_CLASS.collapse}:focus-visible {
  opacity: 1;
}
:host:has(.${GALLERY_CLASS.casesCollapsed}) .${GALLERY_CLASS.collapse} {
  left: 2px;
  opacity: 1;
}
.${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed} {
  grid-template-columns: 0 minmax(0, 1fr);
}
.${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.cases} {
  display: none;
}
.${GALLERY_CLASS.details} {
  position: absolute;
  top: 38px;
  left: 256px;
  z-index: 20;
  width: 320px;
  max-height: min(512px, calc(100% - 45px));
  overflow: auto;
  padding: 0.45rem;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: var(--radius-md);
  background: var(--bg);
  box-shadow: var(--shadow-md);
  font-size: 0.8rem;
  scrollbar-width: none;
}
.${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
  width: min(448px, calc(100% - 270px));
  max-height: calc(100% - 45px);
}
.${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.details} {
  left: 5px;
}
.${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
  width: min(448px, calc(100% - 10px));
}
.${GALLERY_CLASS.detailsHeader} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
}
.${GALLERY_CLASS.title} {
  font-size: 1.5rem;
  margin: 0;
  font-weight: 700;
}
.${GALLERY_CLASS.detailsHeader} > button {
  min-height: 1.65rem;
  padding: 0.2rem 0.35rem;
  font-size: 0.68rem;
  white-space: nowrap;
}
.${GALLERY_CLASS.detailsCollapsed} > :not(.${GALLERY_CLASS.detailsHeader}) {
  display: none;
}
.${GALLERY_CLASS.contexts} {
  display: flex;
  gap: 0.35rem;
  margin: 0.2rem 0 0.45rem;
}
.${GALLERY_CLASS.contexts} > button {
  flex: 1;
  min-height: 2rem;
  padding: 0.35rem;
  font-size: 0.72rem;
}
.${GALLERY_CLASS.details} > [role="tablist"] {
  display: flex;
  gap: 0.35rem;
  margin: 0.45rem 0 0.35rem;
  border-bottom: 1px solid var(--surface-border);
}
.${GALLERY_CLASS.details} > [role="tablist"] > button {
  flex: 1;
  padding: 0.35rem 0.45rem;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--muted);
}
.${GALLERY_CLASS.details} > [role="tablist"] > button[aria-selected="true"] {
  border-bottom-color: var(--accent-strong);
  background: var(--soft-surface-bg);
  color: var(--text);
}
button,
input,
select,
textarea {
  font: inherit;
  color: var(--text);
  background: var(--control-secondary-bg);
  border: 1px solid var(--control-secondary-border);
  border-radius: var(--radius-sm);
  padding: 0.35rem;
}
button {
  cursor: pointer;
}
button:hover {
  background: var(--control-secondary-hover-bg);
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:focus-visible,
input:focus-visible,
select:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}
button[aria-pressed="true"] {
  border-color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 14%, var(--soft-surface-bg));
}
input[type="checkbox"] {
  width: auto;
}
input,
select,
textarea {
  max-width: 100%;
  width: 100%;
}
input,
textarea {
  background: var(--field-bg);
}
.${GALLERY_CLASS.metadataValue} {
  margin: 0.5rem 0;
}
.${GALLERY_CLASS.metadataValueLabel} {
  display: grid;
  gap: 0.35rem;
}
.${GALLERY_CLASS.metadataListRow} {
  padding: 0.25rem;
  border-bottom: 1px solid var(--panel-card-border);
}
fieldset {
  margin: 0.6rem 0;
  padding: 0.6rem;
  border: 1px solid var(--panel-card-border);
  min-width: 0;
  border-radius: var(--radius-sm);
}
legend,
h3 {
  font-weight: 600;
}
h3 {
  font-size: 0.78rem;
  margin: 0.45rem 0 0.2rem;
}
.${GALLERY_CLASS.details} p {
  font-size: 0.78rem;
  margin: 0.35rem 0;
  color: var(--muted);
}
pre {
  font-size: 0.72rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--code-bg);
  color: var(--code-text);
  border: 1px solid var(--code-border);
  border-radius: var(--radius-md);
  padding: 0.75rem;
  margin: 0.35rem 0 0;
}
.${GALLERY_CLASS.error} {
  color: var(--danger);
}
.${GALLERY_CLASS.metadataEditor} > select {
  margin: 0.35rem 0;
}
@media (max-width: 860px) {
  .${GALLERY_CLASS.layout} {
    grid-template-columns: 180px minmax(0, 1fr);
  }
  .${GALLERY_CLASS.details} {
    left: 180px;
    width: min(320px, calc(100% - 180px));
    max-height: calc(100% - 45px);
  }
  .${GALLERY_CLASS.collapse} {
    left: 156px;
  }
  .${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
    width: calc(100% - 185px);
  }
  .${GALLERY_CLASS.title} {
    font-size: 1rem;
  }
}

/* The optional column layout keeps every pane in document flow. */
${GALLERY_COLUMNS_HOST} {
  height: auto;
  min-height: 0;
  container-type: inline-size;
  container-name: gallery-columns;
  font-family: inherit;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout} {
  grid-template-columns: 210px minmax(320px, 1fr) 330px;
  gap: 12px;
  height: var(--gallery-height, 780px);
  min-height: 0;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} {
  grid-column: 1;
  grid-row: 1;
  margin: 0;
  padding: 18px 12px;
  z-index: auto;
  border-radius: 10px;
  box-shadow: none;
  background: var(--surface);
  scrollbar-width: thin;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} > h2 {
  font-size: 0.875rem;
  line-height: 1.5;
  padding-right: 28px;
  margin: 0 0 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} > input {
  font-size: 0.875rem;
  line-height: 1.4;
  min-height: 38px;
  padding: 8px 10px;
  margin: 0 0 14px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} h3 {
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--muted);
  margin: 22px 8px 8px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} > button {
  font-size: 0.875rem;
  line-height: 1.4;
  min-height: 38px;
  margin: 3px 0;
  padding: 9px 10px;
  border-color: transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  overflow-wrap: anywhere;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} > button:hover {
  background: var(--soft-surface-bg);
  border-color: var(--surface-border);
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} > button[aria-current="true"] {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--text);
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.preview} {
  grid-column: 2;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  isolation: isolate;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: 10px;
  background: var(--surface);
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.previewHeader} {
  padding: 18px 20px 15px;
  border-bottom: 1px solid var(--panel-header-border);
  flex: none;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.previewHeader} h2 {
  font-size: 1rem;
  margin: 0 0 4px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.previewHeader} p {
  font-size: 0.8125rem;
  line-height: 1.5;
  margin: 0;
  color: var(--muted);
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.preview} > [data-flowgraph-workbench] {
  ${inheritedTheme}
  --fg-font: inherit;
  font-family: inherit;
  flex: 1;
  min-height: 0;
  height: auto;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details},
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
  position: relative;
  inset: auto;
  z-index: auto;
  grid-column: 3;
  grid-row: 1;
  width: auto;
  height: 100%;
  min-width: 0;
  max-height: none;
  overflow: auto;
  padding: 18px;
  background: var(--surface);
  border-radius: 10px;
  box-shadow: none;
  font-size: 0.875rem;
  scrollbar-width: thin;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.detailsHeader} {
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 16px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.title} {
  font-size: 1.125rem;
  line-height: 1.4;
  min-width: 0;
  overflow-wrap: anywhere;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.detailsHeader} > button {
  font-size: 0.75rem;
  line-height: 1.4;
  min-height: 32px;
  padding: 6px 8px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.contexts} {
  margin: 0 0 16px;
  flex-wrap: wrap;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.contexts} > button {
  font-size: 0.875rem;
  min-height: 36px;
  padding: 7px 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} > [role="tablist"] {
  gap: 0;
  margin: 0 0 16px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} > [role="tablist"] > button {
  font-size: 0.875rem;
  padding: 10px 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} > button {
  min-height: 36px;
  margin: 0 0 12px;
  padding: 7px 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} h3 {
  font-size: 0.8125rem;
  margin: 20px 0 6px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} p {
  font-size: 0.875rem;
  line-height: 1.65;
  margin: 0 0 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} pre {
  font-size: 0.75rem;
  line-height: 1.65;
  margin-top: 8px;
  max-width: 100%;
  overflow: auto;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} input,
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} select,
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} textarea {
  min-height: 36px;
  padding: 7px 9px;
  font-size: 0.875rem;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} input[type="checkbox"] {
  min-height: 0;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details} fieldset {
  padding: 12px;
  margin: 14px 0;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.collapse} {
  top: 17px;
  left: 174px;
  width: 28px;
  min-height: 28px;
  padding: 0;
  font-size: 20px;
  opacity: 1;
  z-index: 2;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed} {
  grid-template-columns: 0 minmax(320px, 1fr) 330px;
  column-gap: 0;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.preview} {
  margin-right: 12px;
}
${GALLERY_COLUMNS_HOST}:has(.${GALLERY_CLASS.casesCollapsed}) .${GALLERY_CLASS.collapse} {
  top: 17px;
  left: 12px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.previewHeader} {
  padding-left: 52px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
  grid-template-columns: 210px minmax(320px, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) .${GALLERY_CLASS.cases} {
  grid-row: 1 / span 2;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) .${GALLERY_CLASS.preview} {
  grid-column: 2;
  grid-row: 2;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout} .${GALLERY_CLASS.details}.${GALLERY_CLASS.detailsCollapsed} {
  grid-column: 2;
  grid-row: 1;
  height: auto;
  overflow: visible;
  padding: 12px 18px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details}.${GALLERY_CLASS.detailsCollapsed} > :not(.${GALLERY_CLASS.detailsHeader}) {
  display: none;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.details}.${GALLERY_CLASS.detailsCollapsed} {
  padding-left: 52px;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.detailsCollapsed} .${GALLERY_CLASS.detailsHeader} {
  align-items: center;
  margin: 0;
}
${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
  grid-template-columns: 0 minmax(320px, 1fr);
}

@container gallery-columns (max-width:1100px) {
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout} {
    grid-template-columns: 200px minmax(0, 1fr);
    grid-template-rows: minmax(440px, 1fr) minmax(280px, 0.7fr);
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} {
    grid-row: 1 / span 2;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.preview} {
    grid-column: 2;
    grid-row: 1;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details},
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
    grid-column: 2;
    grid-row: 2;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.collapse} {
    left: 164px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed} {
    grid-template-columns: 0 minmax(0, 1fr);
    column-gap: 0;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.preview} {
    margin-right: 0;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
    grid-template-columns: 200px minmax(0, 1fr);
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
    grid-template-columns: 0 minmax(0, 1fr);
  }
}
@container gallery-columns (max-width:680px) {
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout} {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 240px 560px auto;
    height: auto;
    row-gap: 12px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.cases} {
    grid-column: 1;
    grid-row: 1;
    max-height: 240px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.preview} {
    grid-column: 1;
    grid-row: 2;
    height: 560px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details},
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.details}.${GALLERY_CLASS.metadataActive} {
    grid-column: 1;
    grid-row: 3;
    height: 480px;
    max-height: 480px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.collapse} {
    left: calc(100% - 40px);
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed} {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 560px auto;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.preview} {
    grid-column: 1;
    grid-row: 1;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.casesCollapsed} .${GALLERY_CLASS.details} {
    grid-column: 1;
    grid-row: 2;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 240px auto 560px;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) .${GALLERY_CLASS.cases} {
    grid-column: 1;
    grid-row: 1;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}:has(> .${GALLERY_CLASS.detailsCollapsed}) .${GALLERY_CLASS.preview} {
    grid-column: 1;
    grid-row: 3;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout} .${GALLERY_CLASS.details}.${GALLERY_CLASS.detailsCollapsed} {
    grid-column: 1;
    grid-row: 2;
    height: auto;
    max-height: none;
  }
  ${GALLERY_COLUMNS_HOST} .${GALLERY_CLASS.layout}.${GALLERY_CLASS.casesCollapsed}:has(> .${GALLERY_CLASS.detailsCollapsed}) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 560px;
  }
  ${GALLERY_COLUMNS_HOST} ${COLLAPSED_GALLERY_SIDES} .${GALLERY_CLASS.preview} {
    grid-row: 2;
  }
  ${GALLERY_COLUMNS_HOST} ${COLLAPSED_GALLERY_SIDES} .${GALLERY_CLASS.details} {
    grid-row: 1;
    padding-left: 52px;
  }
}
`;

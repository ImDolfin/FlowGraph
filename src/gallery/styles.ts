import { WORKBENCH_THEME_CSS } from "../workbench/styles.js";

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
.fg-gallery {
  position: relative;
  display: grid;
  grid-template-columns: 256px minmax(0, 1fr);
  height: 100%;
  min-height: 650px;
}
.fg-gallery-cases {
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
.fg-gallery-cases > h2 {
  font-size: 0.9rem;
  font-weight: 700;
  margin: 0 0 0.25rem;
}
.fg-gallery-cases > input {
  width: 100%;
  min-height: 1.25rem;
  padding: 0.2rem 0.35rem;
  font-size: 0.72rem;
  margin-bottom: 0.3rem;
}
.fg-gallery-cases h3 {
  margin: 0.45rem 0 0.2rem;
  font-size: 0.78rem;
}
.fg-gallery-cases > button {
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
.fg-gallery-cases > button:hover {
  border-color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 12%, var(--soft-surface-bg));
  color: var(--text);
}
.fg-gallery-cases > button[aria-current="true"] {
  border-color: var(--accent-strong);
  background: color-mix(in srgb, var(--accent-strong) 20%, var(--soft-surface-bg));
  color: var(--text);
}
.fg-gallery-preview {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}
.fg-gallery-collapse {
  position: absolute;
  top: 2px;
  left: 230px;
  z-index: 80;
  width: 18px;
  min-height: 20px;
  padding: 0;
  opacity: 0;
}
.fg-gallery-collapse:hover,
.fg-gallery-collapse:focus-visible {
  opacity: 1;
}
:host:has(.cases-collapsed) .fg-gallery-collapse {
  left: 2px;
  opacity: 1;
}
.fg-gallery.cases-collapsed {
  grid-template-columns: 0 minmax(0, 1fr);
}
.cases-collapsed .fg-gallery-cases {
  display: none;
}
.fg-gallery-details {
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
.fg-gallery-details.is-metadata {
  width: min(448px, calc(100% - 270px));
  max-height: calc(100% - 45px);
}
.cases-collapsed .fg-gallery-details {
  left: 5px;
}
.cases-collapsed .fg-gallery-details.is-metadata {
  width: min(448px, calc(100% - 10px));
}
.fg-gallery-details-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
}
.fg-gallery-title {
  font-size: 1.5rem;
  margin: 0;
  font-weight: 700;
}
.fg-gallery-details-header > button {
  min-height: 1.65rem;
  padding: 0.2rem 0.35rem;
  font-size: 0.68rem;
  white-space: nowrap;
}
.details-collapsed > :not(.fg-gallery-details-header) {
  display: none;
}
.fg-gallery-contexts {
  display: flex;
  gap: 0.35rem;
  margin: 0.2rem 0 0.45rem;
}
.fg-gallery-contexts > button {
  flex: 1;
  min-height: 2rem;
  padding: 0.35rem;
  font-size: 0.72rem;
}
.fg-gallery-details > [role="tablist"] {
  display: flex;
  gap: 0.35rem;
  margin: 0.45rem 0 0.35rem;
  border-bottom: 1px solid var(--surface-border);
}
.fg-gallery-details > [role="tablist"] > button {
  flex: 1;
  padding: 0.35rem 0.45rem;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--muted);
}
.fg-gallery-details > [role="tablist"] > button[aria-selected="true"] {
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
.gallery-metadata-value {
  margin: 0.5rem 0;
}
.gallery-metadata-value__label {
  display: grid;
  gap: 0.35rem;
}
.gallery-metadata-list-row {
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
.fg-gallery-details p {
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
.fg-gallery-error {
  color: var(--danger);
}
.gallery-metadata-editor > select {
  margin: 0.35rem 0;
}
@media (max-width: 860px) {
  .fg-gallery {
    grid-template-columns: 180px minmax(0, 1fr);
  }
  .fg-gallery-details {
    left: 180px;
    width: min(320px, calc(100% - 180px));
    max-height: calc(100% - 45px);
  }
  .fg-gallery-collapse {
    left: 156px;
  }
  .fg-gallery-details.is-metadata {
    width: calc(100% - 185px);
  }
  .fg-gallery-title {
    font-size: 1rem;
  }
}

/* The optional column layout keeps every pane in document flow. */
:host([data-gallery-layout="columns"]) {
  height: auto;
  min-height: 0;
  container-type: inline-size;
  container-name: gallery-columns;
  font-family: inherit;
}
:host([data-gallery-layout="columns"]) .fg-gallery {
  grid-template-columns: 210px minmax(320px, 1fr) 330px;
  gap: 12px;
  height: var(--gallery-height, 780px);
  min-height: 0;
}
:host([data-gallery-layout="columns"]) .fg-gallery-cases {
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
:host([data-gallery-layout="columns"]) .fg-gallery-cases > h2 {
  font-size: 0.875rem;
  line-height: 1.5;
  padding-right: 28px;
  margin: 0 0 12px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-cases > input {
  font-size: 0.875rem;
  line-height: 1.4;
  min-height: 38px;
  padding: 8px 10px;
  margin: 0 0 14px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-cases h3 {
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--muted);
  margin: 22px 8px 8px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
:host([data-gallery-layout="columns"]) .fg-gallery-cases > button {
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
:host([data-gallery-layout="columns"]) .fg-gallery-cases > button:hover {
  background: var(--soft-surface-bg);
  border-color: var(--surface-border);
}
:host([data-gallery-layout="columns"]) .fg-gallery-cases > button[aria-current="true"] {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--text);
}
:host([data-gallery-layout="columns"]) .fg-gallery-preview {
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
:host([data-gallery-layout="columns"]) .fg-gallery-preview-header {
  padding: 18px 20px 15px;
  border-bottom: 1px solid var(--panel-header-border);
  flex: none;
}
:host([data-gallery-layout="columns"]) .fg-gallery-preview-header h2 {
  font-size: 1rem;
  margin: 0 0 4px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-preview-header p {
  font-size: 0.8125rem;
  line-height: 1.5;
  margin: 0;
  color: var(--muted);
}
:host([data-gallery-layout="columns"]) .fg-gallery-preview > [data-flowgraph-workbench] {
  ${inheritedTheme}
  --fg-font: inherit;
  font-family: inherit;
  flex: 1;
  min-height: 0;
  height: auto;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details,
:host([data-gallery-layout="columns"]) .fg-gallery-details.is-metadata {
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
:host([data-gallery-layout="columns"]) .fg-gallery-details-header {
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 16px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-title {
  font-size: 1.125rem;
  line-height: 1.4;
  min-width: 0;
  overflow-wrap: anywhere;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details-header > button {
  font-size: 0.75rem;
  line-height: 1.4;
  min-height: 32px;
  padding: 6px 8px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-contexts {
  margin: 0 0 16px;
  flex-wrap: wrap;
}
:host([data-gallery-layout="columns"]) .fg-gallery-contexts > button {
  font-size: 0.875rem;
  min-height: 36px;
  padding: 7px 12px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details > [role="tablist"] {
  gap: 0;
  margin: 0 0 16px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details > [role="tablist"] > button {
  font-size: 0.875rem;
  padding: 10px 12px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details > button {
  min-height: 36px;
  margin: 0 0 12px;
  padding: 7px 12px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details h3 {
  font-size: 0.8125rem;
  margin: 20px 0 6px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details p {
  font-size: 0.875rem;
  line-height: 1.65;
  margin: 0 0 12px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details pre {
  font-size: 0.75rem;
  line-height: 1.65;
  margin-top: 8px;
  max-width: 100%;
  overflow: auto;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details input,
:host([data-gallery-layout="columns"]) .fg-gallery-details select,
:host([data-gallery-layout="columns"]) .fg-gallery-details textarea {
  min-height: 36px;
  padding: 7px 9px;
  font-size: 0.875rem;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details input[type="checkbox"] {
  min-height: 0;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details fieldset {
  padding: 12px;
  margin: 14px 0;
}
:host([data-gallery-layout="columns"]) .fg-gallery-collapse {
  top: 17px;
  left: 174px;
  width: 28px;
  min-height: 28px;
  padding: 0;
  font-size: 20px;
  opacity: 1;
  z-index: 2;
}
:host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed {
  grid-template-columns: 0 minmax(320px, 1fr) 330px;
  column-gap: 0;
}
:host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-preview {
  margin-right: 12px;
}
:host([data-gallery-layout="columns"]):has(.cases-collapsed) .fg-gallery-collapse {
  top: 17px;
  left: 12px;
}
:host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-preview-header {
  padding-left: 52px;
}
:host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) {
  grid-template-columns: 210px minmax(320px, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
}
:host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) .fg-gallery-cases {
  grid-row: 1 / span 2;
}
:host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) .fg-gallery-preview {
  grid-column: 2;
  grid-row: 2;
}
:host([data-gallery-layout="columns"]) .fg-gallery .fg-gallery-details.details-collapsed {
  grid-column: 2;
  grid-row: 1;
  height: auto;
  overflow: visible;
  padding: 12px 18px;
}
:host([data-gallery-layout="columns"]) .fg-gallery-details.details-collapsed > :not(.fg-gallery-details-header) {
  display: none;
}
:host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-details.details-collapsed {
  padding-left: 52px;
}
:host([data-gallery-layout="columns"]) .details-collapsed .fg-gallery-details-header {
  align-items: center;
  margin: 0;
}
:host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed:has(> .details-collapsed) {
  grid-template-columns: 0 minmax(320px, 1fr);
}

@container gallery-columns (max-width:1100px) {
  :host([data-gallery-layout="columns"]) .fg-gallery {
    grid-template-columns: 200px minmax(0, 1fr);
    grid-template-rows: minmax(440px, 1fr) minmax(280px, 0.7fr);
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-cases {
    grid-row: 1 / span 2;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-preview {
    grid-column: 2;
    grid-row: 1;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-details,
  :host([data-gallery-layout="columns"]) .fg-gallery-details.is-metadata {
    grid-column: 2;
    grid-row: 2;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-collapse {
    left: 164px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed {
    grid-template-columns: 0 minmax(0, 1fr);
    column-gap: 0;
  }
  :host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-preview {
    margin-right: 0;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) {
    grid-template-columns: 200px minmax(0, 1fr);
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed:has(> .details-collapsed) {
    grid-template-columns: 0 minmax(0, 1fr);
  }
}
@container gallery-columns (max-width:680px) {
  :host([data-gallery-layout="columns"]) .fg-gallery {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 240px 560px auto;
    height: auto;
    row-gap: 12px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-cases {
    grid-column: 1;
    grid-row: 1;
    max-height: 240px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-preview {
    grid-column: 1;
    grid-row: 2;
    height: 560px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-details,
  :host([data-gallery-layout="columns"]) .fg-gallery-details.is-metadata {
    grid-column: 1;
    grid-row: 3;
    height: 480px;
    max-height: 480px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery-collapse {
    left: calc(100% - 40px);
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 560px auto;
  }
  :host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-preview {
    grid-column: 1;
    grid-row: 1;
  }
  :host([data-gallery-layout="columns"]) .cases-collapsed .fg-gallery-details {
    grid-column: 1;
    grid-row: 2;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 240px auto 560px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) .fg-gallery-cases {
    grid-column: 1;
    grid-row: 1;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery:has(> .details-collapsed) .fg-gallery-preview {
    grid-column: 1;
    grid-row: 3;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery .fg-gallery-details.details-collapsed {
    grid-column: 1;
    grid-row: 2;
    height: auto;
    max-height: none;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed:has(> .details-collapsed) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 560px;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed:has(> .details-collapsed) .fg-gallery-preview {
    grid-row: 2;
  }
  :host([data-gallery-layout="columns"]) .fg-gallery.cases-collapsed:has(> .details-collapsed) .fg-gallery-details {
    grid-row: 1;
    padding-left: 52px;
  }
}
`;

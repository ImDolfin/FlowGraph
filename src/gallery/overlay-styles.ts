import { GALLERY_CLASS } from "./dom-hooks.js";

// The column layout builds on these base rules and overrides them in a separate stylesheet.
/** Base gallery and overlay presentation. */
export const GALLERY_OVERLAY_CSS = `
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
`;

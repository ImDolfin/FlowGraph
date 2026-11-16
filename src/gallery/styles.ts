import { WORKBENCH_THEME_CSS } from "../workbench/styles.js";

/** Scoped sidebar and floating details presentation for the metadata gallery. */
export const galleryStyles = WORKBENCH_THEME_CSS + `
:host{display:block;position:relative;height:100%;min-height:650px;font-size:16px;color:var(--text);letter-spacing:.01em}
*{box-sizing:border-box}[hidden]{display:none!important}
.fg-gallery{position:relative;display:grid;grid-template-columns:256px minmax(0,1fr);height:100%;min-height:650px}
.fg-gallery-cases{grid-column:1;grid-row:1;position:relative;z-index:35;overflow:auto;margin:0 .35rem;padding:.35rem;border:1px solid var(--panel-shell-border-strong);border-radius:var(--radius-md);background:var(--panel-shell-bg-dense);box-shadow:var(--shadow-md);scrollbar-width:none}
.fg-gallery-cases>h2{font-size:.9rem;font-weight:700;margin:0 0 .25rem}
.fg-gallery-cases>input{width:100%;min-height:1.25rem;padding:.2rem .35rem;font-size:.72rem;margin-bottom:.3rem}
.fg-gallery-cases h3{margin:.45rem 0 .2rem;font-size:.78rem}
.fg-gallery-cases>button{display:block;width:100%;min-height:1.5rem;padding:.2rem .35rem;margin:.2rem 0 0;border:1px solid var(--soft-surface-border);background:var(--soft-surface-bg);color:var(--muted);font-size:.72rem;line-height:1.1;text-align:left}
.fg-gallery-cases>button:hover{border-color:var(--accent-strong);background:color-mix(in srgb,var(--accent-strong) 12%,var(--soft-surface-bg));color:var(--text)}
.fg-gallery-cases>button[aria-current=true]{border-color:var(--accent-strong);background:color-mix(in srgb,var(--accent-strong) 20%,var(--soft-surface-bg));color:var(--text)}
.fg-gallery-preview{grid-column:2;grid-row:1;min-width:0;height:100%;overflow:hidden}
.fg-gallery-collapse{position:absolute;top:2px;left:230px;z-index:80;width:18px;min-height:20px;padding:0;opacity:0}
.fg-gallery-collapse:hover,.fg-gallery-collapse:focus-visible{opacity:1}
:host:has(.cases-collapsed) .fg-gallery-collapse{left:2px;opacity:1}
.fg-gallery.cases-collapsed{grid-template-columns:0 minmax(0,1fr)}.cases-collapsed .fg-gallery-cases{display:none}
.fg-gallery-details{position:absolute;top:38px;left:256px;z-index:20;width:320px;max-height:min(512px,calc(100% - 45px));overflow:auto;padding:.45rem;border:1px solid var(--panel-shell-border-strong);border-radius:var(--radius-md);background:var(--bg);box-shadow:var(--shadow-md);font-size:.8rem;scrollbar-width:none}
.fg-gallery-details.is-metadata{width:min(448px,calc(100% - 270px));max-height:calc(100% - 45px)}
.cases-collapsed .fg-gallery-details{left:5px}.cases-collapsed .fg-gallery-details.is-metadata{width:min(448px,calc(100% - 10px))}
.fg-gallery-details-header{display:flex;align-items:center;justify-content:space-between;gap:.35rem}
.fg-gallery-title{font-size:1.5rem;margin:0;font-weight:700}
.fg-gallery-details-header>button{min-height:1.65rem;padding:.2rem .35rem;font-size:.68rem;white-space:nowrap}
.details-collapsed>:not(.fg-gallery-details-header){display:none}
.fg-gallery-contexts{display:flex;gap:.35rem;margin:.2rem 0 .45rem}.fg-gallery-contexts>button{flex:1;min-height:2rem;padding:.35rem;font-size:.72rem}
.fg-gallery-details>[role=tablist]{display:flex;gap:.35rem;margin:.45rem 0 .35rem;border-bottom:1px solid var(--surface-border)}
.fg-gallery-details>[role=tablist]>button{flex:1;padding:.35rem .45rem;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted)}
.fg-gallery-details>[role=tablist]>button[aria-selected=true]{border-bottom-color:var(--accent-strong);background:var(--soft-surface-bg);color:var(--text)}
button,input,select,textarea{font:inherit;color:var(--text);background:var(--control-secondary-bg);border:1px solid var(--control-secondary-border);border-radius:var(--radius-sm);padding:.35rem}
button{cursor:pointer}button:hover{background:var(--control-secondary-hover-bg)}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--focus-ring);outline-offset:1px}
button[aria-pressed=true]{border-color:var(--accent-strong);background:color-mix(in srgb,var(--accent-strong) 14%,var(--soft-surface-bg))}
input[type=checkbox]{width:auto}input,select,textarea{max-width:100%;width:100%}input,textarea{background:var(--field-bg)}
.gallery-metadata-value{margin:.5rem 0}.gallery-metadata-value__label{display:grid;gap:.35rem}.gallery-metadata-list-row{padding:.25rem;border-bottom:1px solid var(--panel-card-border)}
fieldset{margin:.6rem 0;padding:.6rem;border:1px solid var(--panel-card-border);min-width:0;border-radius:var(--radius-sm)}
legend,h3{font-weight:600}h3{font-size:.78rem;margin:.45rem 0 .2rem}.fg-gallery-details p{font-size:.78rem;margin:.35rem 0;color:var(--muted)}
pre{font-size:.72rem;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--code-bg);color:var(--code-text);border:1px solid var(--code-border);border-radius:var(--radius-md);padding:.75rem;margin:.35rem 0 0}
.fg-gallery-error{color:var(--danger)}.gallery-metadata-editor>select{margin:.35rem 0}
@media(max-width:860px){.fg-gallery{grid-template-columns:180px minmax(0,1fr)}.fg-gallery-details{left:180px;width:min(320px,calc(100% - 180px));max-height:calc(100% - 45px)}.fg-gallery-collapse{left:156px}.fg-gallery-details.is-metadata{width:calc(100% - 185px)}.fg-gallery-title{font-size:1rem}}
`;

/** Scoped presentation for the gallery shell; editor controls retain workbench-owned styles. */
export const galleryStyles = `
:host{display:block;height:100%;min-height:650px;color:#d9e5f2;font:14px system-ui,sans-serif;background:#17212d}
*{box-sizing:border-box}[hidden]{display:none!important}
.fg-gallery{display:grid;grid-template-columns:220px minmax(300px,1fr) minmax(300px,370px);height:calc(100% - 36px);min-height:650px}
.fg-gallery:has(.is-metadata){grid-template-columns:220px minmax(300px,1fr) minmax(380px,500px)}
.fg-gallery.cases-collapsed,.fg-gallery.cases-collapsed:has(.is-metadata){grid-template-columns:minmax(300px,1fr) minmax(300px,500px)}
.cases-collapsed .fg-gallery-cases{display:none}.fg-gallery-collapse{height:30px;margin:3px}
.fg-gallery-cases,.fg-gallery-details{overflow:auto;padding:12px;border-right:1px solid #52657a}
.fg-gallery-cases button{display:block;width:100%;text-align:left;margin:4px 0}
.fg-gallery-preview{min-width:0;height:100%;overflow:hidden}
.fg-gallery-details{border-left:1px solid #52657a;border-right:0}
button,input,select,textarea{font:inherit;color:inherit;background:#233346;border:1px solid #566a82;border-radius:4px;padding:6px}
button{cursor:pointer}button:hover{background:#314861}button:disabled{opacity:.5;cursor:default}
button[aria-current=true],button[aria-selected=true]{border-color:#8fc4ff;background:#345272}
input[type=checkbox]{width:auto}input,select,textarea{max-width:100%;width:100%}button{margin:3px}
.gallery-metadata-value{margin:8px 0}.gallery-metadata-value__label{display:grid;gap:5px}
.gallery-metadata-list-row{padding:4px;border-bottom:1px solid #405269}
fieldset{margin:10px 0;padding:9px;border:1px solid #52657a;min-width:0}
legend,h2,h3{font-weight:600}h2{font-size:18px}h3{font-size:14px}
pre{font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;background:#121b25;padding:8px}
.fg-gallery-error{color:#ffb4a8}.gallery-metadata-editor>select{margin:6px 0}
@media(max-width:1050px){.fg-gallery,.fg-gallery:has(.is-metadata){grid-template-columns:180px minmax(280px,1fr) 320px}}
@media(max-width:800px){.fg-gallery,.fg-gallery:has(.is-metadata){display:flex;flex-direction:column;height:auto}.fg-gallery-cases{height:200px}.fg-gallery-preview{height:600px}.fg-gallery-details{max-height:650px}}
`;


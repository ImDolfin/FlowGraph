const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const ICON_VIEW_BOX = "0 0 24 24";
const ICON_STROKE_WIDTH = "1.6";
const BRAND_MARK_SIZE = 34;

const sections = [
  { id: "playground", title: "Graph playground", icon: "M4 4h5v5H4zM15 4h5v5h-5zM15 15h5v5h-5zM9 6.5h6M17.5 9v6", description: "Edit a workflow, save a local draft, or take your document with you as JSON." },
  { id: "gallery", title: "Control gallery", icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z", description: "Choose a control, edit the live preview, then change its metadata and inspect the result." },
  {
    id: "panels",
    title: "Asset assignment",
    icon: "M3 4h18v16H3zM3 9h18M14 9v11",
    description: "Choose a station, check an asset and assign it. The station card and graph update; " +
      "Undo restores the previous assignment. Switching tabs keeps your inputs. Reset or reload clears this local demo."
  },
  { id: "workbench", title: "Multiple workspaces", icon: "M3 4h8v16H3zM15 4h6v16h-6z", description: "Edit either workspace and compare the result. Each editor owns its document, selection, history, and view." }
];

function element(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function icon(path) {
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("viewBox", ICON_VIEW_BOX);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", ICON_STROKE_WIDTH);
  svg.setAttribute("stroke-linejoin", "round");
  const shape = document.createElementNS(svg.namespaceURI, "path");
  shape.setAttribute("d", path);
  svg.append(shape);
  return svg;
}

/** Shared application chrome for the independently runnable browser examples. */
export function mountExampleShell({ active, title } = {}) {
  const current = sections.find(section => section.id === active) ?? sections[0];
  const mount = document.querySelector("#demo-shell");
  const main = document.querySelector(".demo-main");
  if (!mount || !main) throw new Error("An example needs a shell mount and a main content region.");
  main.id ||= "demo-content";
  const skip = element("a", "demo-skip", "Skip to content");
  skip.href = `#${main.id}`;
  const sidebar = element("aside", "demo-sidebar");
  sidebar.setAttribute("aria-label", "Playground navigation");
  const brand = element("a", "demo-brand");
  brand.href = new URL("../playground/index.html", import.meta.url).href;
  const mark = element("img");
  mark.src = new URL("../playground/mark.svg", import.meta.url).href;
  mark.width = BRAND_MARK_SIZE;
  mark.height = BRAND_MARK_SIZE;
  mark.alt = "";
  const wordmark = element("span", "", "FlowGraph");
  wordmark.append(element("small", "", "PLAYGROUND"));
  brand.append(mark, wordmark);
  const label = element("p", "demo-nav-label", "Explore");
  const navigation = element("nav", "demo-navigation");
  navigation.setAttribute("aria-label", "Explore examples");
  for (const section of sections) {
    const link = element("a", "demo-nav-link");
    link.href = new URL(`../${section.id}/index.html`, import.meta.url).href;
    link.append(icon(section.icon), element("span", "", section.title));
    if (section.id === current.id) link.setAttribute("aria-current", "page");
    navigation.append(link);
  }
  const note = element("div", "demo-sidebar-note");
  note.append(element("strong", "", "One library. A few possibilities."), element("p", "", "Explore the editor, its controls, and the ways your application can connect to it."));
  const footer = element("div", "demo-sidebar-footer");
  footer.append(element("strong", "", "Runs in your browser"), element("p", "", "No account required. Use sample data while you explore."));
  sidebar.append(brand, label, navigation, note, footer);
  mount.replaceChildren(skip, sidebar);

  const topbar = element("header", "demo-topbar");
  const breadcrumb = element("div", "demo-breadcrumb");
  breadcrumb.append(element("span", "", "Explore"), element("span", "demo-separator", "/"), element("strong", "", title ?? current.title));
  const help = element("button", "demo-button demo-button-quiet", "Quick guide");
  help.type = "button";
  if (current.id === "playground") help.dataset.action = "guide";
  else {
    const dialog = element("dialog", "demo-help");
    const heading = element("h2", "", current.title);
    heading.id = "demo-help-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    const close = element("button", "demo-button", "Got it");
    close.type = "button";
    close.addEventListener("click", () => dialog.close());
    dialog.append(heading, element("p", "", current.description), element("p", "demo-help-note", "These are live editor examples. Resetting an example starts a new experiment; sample callbacks run locally in your browser."), close);
    mount.append(dialog);
    help.addEventListener("click", () => dialog.showModal());
  }
  topbar.append(breadcrumb, help);
  main.prepend(topbar);
}

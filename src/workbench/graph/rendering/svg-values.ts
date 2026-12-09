/** SVG elements rendered by the graph. */
export const SVG_ELEMENT = {
  group: "g",
  svg: "svg",
  definitions: "defs",
  mask: "mask",
  filter: "filter",
  gaussianBlur: "feGaussianBlur",
  rect: "rect",
  path: "path",
  circle: "circle",
  text: "text",
  title: "title",
  // Connection block panels use HTML controls inside the SVG route layer.
  foreignObject: "foreignObject",
} as const;
/** Attribute names used for route and mask geometry. */
export const SVG_ATTRIBUTE = {
  mask: "mask",
  maskUnits: "maskUnits",
  maskType: "mask-type",
  filterUnits: "filterUnits",
  x: "x",
  y: "y",
  width: "width",
  height: "height",
  filterColorSpace: "color-interpolation-filters",
  blurDeviation: "stdDeviation",
  fill: "fill",
  radius: "r",
  cornerRadius: "rx",
  filter: "filter",
  transform: "transform",
  tabIndex: "tabindex",
  pathData: "d",
  centerX: "cx",
  centerY: "cy",
  textAnchor: "text-anchor",
} as const;

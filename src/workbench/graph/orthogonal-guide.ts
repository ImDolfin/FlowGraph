// Keep the guide planner usable without the full route pipeline and its rendered geometry.
export { orthogonalContact, orthogonalPathCost, validOrthogonalGuide } from "./routes/guide-geometry.js";
export type { OrthogonalContact, OrthogonalGuideRequest } from "./routes/guide-geometry.js";
export { planOrthogonalGuide } from "./routes/guide-planner.js";

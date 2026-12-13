import { assetPanelOperations } from "./operations.mjs";

const assets = [
  { id: "valve", name: "Valve assembly" },
  { id: "pump", name: "Pump housing" },
  { id: "record", name: "Maintenance record" },
];

/** Integration-owned endpoint registration; a backend can register these same semantic handlers. */
export function registerEndpoints() {
  return new Map([
    [
      assetPanelOperations.search,
      async (request) => {
        if (typeof request?.query !== "string" || typeof request?.nodeId !== "string") {
          throw Error("Search requires a query and station identity.");
        }
        return assets.filter((asset) => asset.name.toLowerCase().includes(request.query.toLowerCase()));
      },
    ],
    [
      assetPanelOperations.assign,
      async (request) => {
        const asset = assets.find((asset) => asset.id === request?.assetId);
        if (typeof request?.nodeId !== "string" || !asset) {
          throw Error("Select a station and a known asset.");
        }
        return { assigned: true, assetName: asset.name };
      },
    ],
    [
      assetPanelOperations.submitNote,
      async (request) => {
        if (typeof request?.text !== "string" || !request.text.trim()) {
          throw Error("A note is required.");
        }
        return { message: `Note received: ${request.text.trim()}` };
      },
    ],
  ]);
}

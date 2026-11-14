/** Example-owned action recipe; integrating applications supply their own projection. */
export function projectExampleActions(schema, target, document) {
  const entity = target.kind === "node" ? document.nodes.find(node => node.id === target.id) : target.kind === "connection" ? document.connections.find(edge => edge.id === target.id)
    : [...document.nodes, ...document.connections].flatMap(owner => Object.values(owner.blocks).flat()).find(block => block.id === target.id);
  const definition = (target.kind === "node" ? schema.nodes : target.kind === "connection" ? schema.connections : schema.blocks).find(item => item.type === entity?.type);
  if (!definition) return schema;
  definition.actions = (definition.metadata ?? []).filter(entry => entry.name === "InspectorAction").flatMap((entry, index) => {
    const field = definition.fields.find(field => field.id === entry.values.dataField);
    if (!field) return [];
    return [{ id: "metadata-action:" + index, label: entry.values.label, fieldId: field.id, operation: { operationId: "gallery.action", request: { source: "object", properties: {
      action: { source: "literal", value: entry.values.action }, fieldId: { source: "literal", value: field.id },
      value: { source: "target", path: field.binding }, hasDefaultValue: { source: "literal", value: Object.hasOwn(field, "defaultValue") },
      defaultValue: { source: "literal", value: field.defaultValue ?? null }
    } } } }];
  });
  return schema;
}


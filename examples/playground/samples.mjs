// Ordinary public contracts: the samples describe editable workflows, not execution engines.
import { WIRE_FORMAT_VERSION } from "@flowgraph/editor";

const ROUTE_TYPE = "route";
const INPUT_PORT_ID = "in";
const DEFAULT_RETRY_COUNT = 2;
const DEFAULT_PRIORITY = "normal";
const DEFAULT_STAGE = "draft";

const text = (id, label, defaultValue = "", extra = {}) => ({
  id, label, binding: ["values", id], control: "text", value: { type: "string" }, defaultValue, ...extra
});

const choice = (id, label, items, defaultValue) => ({
  id, label, binding: ["values", id], control: "select", value: { type: "string" }, defaultValue,
  options: { kind: "static", items: items.map(([value, label]) => ({ value, label })) }
});

const input = (id = INPUT_PORT_ID, label = "Input") => ({ id, label, direction: "input", connectionTypes: [ROUTE_TYPE] });
const output = (id = "out", label = "Continue") => ({ id, label, direction: "output", connectionTypes: [ROUTE_TYPE] });

function definition(type, label, category, ports, extraFields = []) {
  return {
    type, label, category,
    description: `${label} with editable settings and ordered checklist items.`,
    fields: [
      { id: "name", label: "Name", binding: ["label"], control: "text", value: { type: "string" }, defaultValue: label },
      text("summary", "Description", "Describe this step", { multiline: true, metadata: [{ name: "TextArea", values: { minimumLines: 2, maximumLines: 4 } }] }),
      ...extraFields,
      choice("priority", "Priority", [[DEFAULT_PRIORITY, "Normal"], ["high", "High"], ["low", "Low"]], DEFAULT_PRIORITY),
      { id: "enabled", label: "Step enabled", binding: ["values", "enabled"], control: "boolean", value: { type: "boolean" }, defaultValue: true },
      {
        id: "retries", label: "Retry limit", binding: ["values", "retries"], control: "number",
        value: { type: "number", integer: true, minimum: 0, maximum: 10 }, defaultValue: DEFAULT_RETRY_COUNT,
        description: "An example setting stored in the document; this playground does not execute steps."
      }
    ],
    rules: { ports, blockSlots: [{ id: "checks", label: "Checklist", allowedTypes: ["check", "note"], maxItems: 6 }] },
    appearance: { badges: [["values", "priority"]] }
  };
}

function schema(id, nodes) {
  return {
    kind: "schema", formatVersion: WIRE_FORMAT_VERSION, id,
    fields: [
      text("title", "Workflow name", "Untitled workflow"),
      text("description", "Description", "", { multiline: true }),
      text("owner", "Team", "Design team"),
      choice("stage", "Stage", [[DEFAULT_STAGE, "Draft"], ["review", "In review"], ["ready", "Ready"]], DEFAULT_STAGE)
    ],
    nodes,
    blocks: [
      { type: "check", label: "Checklist item", category: "Annotations", fields: [
        text("task", "Task", "Add a checklist item"),
        { id: "done", label: "Complete", binding: ["values", "done"], control: "boolean", value: { type: "boolean" }, defaultValue: false }
      ] },
      { type: "note", label: "Note", category: "Annotations", fields: [text("message", "Message", "Add a note", { multiline: true })] },
      { type: "record-transition", label: "Record transition", category: "Effects", allowAsEffect: true,
        description: "Describe a record associated with taking this route.",
        fields: [text("message", "Record message", "Record this route transition.", { multiline: true })]
      },
      { type: "send-notification", label: "Send notification", category: "Effects", allowAsEffect: true,
        description: "Describe who should receive an update when taking this route.",
        fields: [
          text("recipient", "Recipient", "Workflow team"),
          text("message", "Notification message", "This route is ready for attention.", { multiline: true })
        ]
      }
    ],
    connections: [{ type: ROUTE_TYPE, label: "Route", fields: [text("note", "Route note", "")],
      blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["record-transition", "send-notification"], maxItems: 4 }]
    }],
    panels: [
      { id: "graph", kind: "builtin", role: "graph", title: "Canvas" },
      {
        id: "inspector", kind: "builtin", role: "inspector", title: "Inspector", dock: "right", showInToolbar: true,
        tabGroup: { id: "details", title: "Details" }
      },
      { id: "document", kind: "builtin", role: "document", title: "Workflow", dock: "right", tabGroup: { id: "details", title: "Details" } },
      {
        id: "catalog", kind: "builtin", role: "catalog", title: "Component library", dock: "left", visible: false,
        showInToolbar: true
      }
    ],
    operations: []
  };
}

function node(id, type, label, x, y, summary, values = {}, checks = []) {
  return {
    id, type, label, position: { x, y },
    values: { summary, priority: DEFAULT_PRIORITY, enabled: true, retries: DEFAULT_RETRY_COUNT, ...values },
    blocks: { checks: checks.map((task, index) => ({ id: `${id}-check-${index + 1}`, type: "check", values: { task, done: false } })) }
  };
}

/** Creates an authored route, optionally seeding its connection-owned Effects slot. */
function route(id, sourceNode, sourcePort, targetNode, targetPort = INPUT_PORT_ID, effects = []) {
  return {
    id, type: ROUTE_TYPE, source: { nodeId: sourceNode, portId: sourcePort },
    target: { nodeId: targetNode, portId: targetPort },
    values: { note: "" }, blocks: effects.length ? { effects } : {}
  };
}

function document(id, schemaId, title, description, owner, nodes, connections) {
  return {
    kind: "document", formatVersion: WIRE_FORMAT_VERSION, id, schemaId,
    values: { title, description, owner, stage: DEFAULT_STAGE }, nodes, connections
  };
}

const contentSchema = schema("playground-content", [
  definition("brief", "Creative brief", "Create", [output("ready", "Ready")], [text("audience", "Audience", "Product teams")]),
  definition("write", "Write draft", "Create", [input(), output("ready", "For review")], [text("writer", "Writer", "Editorial team")]),
  definition("review", "Editorial review", "Review", [input(), output("approved", "Approved"), output("changes", "Changes")], [text("reviewer", "Reviewer", "Editor")]),
  definition("revise", "Make revisions", "Review", [input(), output("ready", "Recheck")]),
  definition("publish", "Publish story", "Deliver", [input(), output("published", "Published")], [choice("channel", "Channel", [["website", "Website"], ["newsletter", "Newsletter"], ["social", "Social"]], "website")]),
  definition("notify", "Notify team", "Deliver", [input()], [text("recipient", "Recipient", "Editorial team")])
]);

const dataSchema = schema("playground-data", [
  definition("source", "Read source", "Ingest", [output("rows", "Rows")], [text("dataset", "Dataset", "Weekly orders")]),
  definition("clean", "Clean records", "Transform", [input(), output("clean", "Cleaned")], [choice("duplicates", "Duplicate policy", [["keep-first", "Keep first"], ["keep-last", "Keep last"]], "keep-first")]),
  definition("validate", "Validate rows", "Transform", [input(), output("valid", "Valid"), output("invalid", "Invalid")]),
  definition("warehouse", "Load warehouse", "Deliver", [input(), output("loaded", "Loaded")], [text("table", "Destination table", "analytics.orders")]),
  definition("quarantine", "Review exceptions", "Deliver", [input()], [text("queue", "Review queue", "Data quality")]),
  definition("report", "Build report", "Deliver", [input()], [text("report", "Report name", "Weekly sales")])
]);

const supportSchema = schema("playground-support", [
  definition("request", "New request", "Receive", [output("received", "Received")], [choice("channel", "Channel", [["email", "Email"], ["chat", "Chat"], ["form", "Form"]], "email")]),
  definition("classify", "Triage request", "Route", [input(), output("standard", "Standard"), output("urgent", "Urgent")]),
  definition("reply", "Prepare reply", "Resolve", [input(), output("ready", "Ready")], [text("team", "Assigned team", "Customer success")]),
  definition("escalate", "Specialist review", "Resolve", [input(), output("resolved", "Resolved")], [text("team", "Assigned team", "Technical support")]),
  definition("follow-up", "Follow up", "Resolve", [input(), output("confirmed", "Confirmed")], [text("template", "Message template", "Resolution confirmation")]),
  definition("close", "Close request", "Complete", [input()], [choice("outcome", "Outcome", [["resolved", "Resolved"], ["answered", "Answered"], ["duplicate", "Duplicate"]], "resolved")])
]);

/** Browser-only authoring presets, including editable route effects; integrations own execution. Mount and edit detached document copies. */
export const samples = [
  {
    id: "content-review", title: "Content review", category: "Editorial", accent: "#8c81ed",
    description: "Take an idea from first draft to a published story, with a human review along the way.",
    tips: [
      "Select the Approved route to edit its effect; open Component library to add another.",
      "Select Editorial review to edit its settings.",
      "Drag a node to rearrange the workflow."
    ],
    schema: contentSchema,
    document: document("content-review-draft", contentSchema.id, "Content review", "A simple editorial workflow, from creative brief to publication.", "Editorial team", [
      node("brief", "brief", "Creative brief", 24, 90, "Start with a good idea", { audience: "Product teams" }, ["Define the audience"]),
      node("draft", "write", "Write draft", 244, 90, "Turn the brief into a story", { writer: "Editorial team" }),
      node("review", "review", "Editorial review", 464, 90, "A fresh pair of eyes", { reviewer: "Managing editor", priority: "high" }, ["Check facts and sources", "Check tone of voice"]),
      node("revise", "revise", "Make revisions", 244, 300, "Incorporate the feedback"),
      node("publish", "publish", "Publish story", 464, 300, "Share it with the world", { channel: "website" }),
      node("notify", "notify", "Notify team", 464, 480, "Let everyone know", { recipient: "Editorial team" })
    ], [
      route("brief-to-draft", "brief", "ready", "draft"),
      route("draft-to-review", "draft", "ready", "review"),
      route("review-to-publish", "review", "approved", "publish", "in", [
        { id: "content-record-approval", type: "record-transition", values: { message: "Record editorial approval before publishing this story." } }
      ]),
      route("review-to-revise", "review", "changes", "revise"),
      route("revise-to-draft", "revise", "ready", "draft"),
      route("publish-to-notify", "publish", "published", "notify")
    ])
  },
  {
    id: "data-pipeline", title: "Data pipeline", category: "Data operations", accent: "#78b4d6",
    description: "Clean and validate a dataset, route exceptions, and prepare the results for reporting.",
    tips: [
      "Select the Invalid route to edit its effect; open Component library to add another.",
      "Select Validate rows to inspect its checklist.",
      "Try Grid in the editor toolbar, then undo the arrangement."
    ],
    schema: dataSchema,
    document: document("data-pipeline-draft", dataSchema.id, "Data pipeline", "A small data quality pipeline with an explicit exception path.", "Data team", [
      node("source", "source", "Read source", 24, 90, "Weekly orders dataset", { dataset: "Weekly orders" }),
      node("clean", "clean", "Clean records", 244, 90, "Normalize and deduplicate", { duplicates: "keep-first" }, ["Normalize date formats"]),
      node("validate", "validate", "Validate rows", 464, 90, "Keep quality visible", {}, ["Require an order ID", "Check order total"]),
      node("warehouse", "warehouse", "Load warehouse", 464, 300, "Ready for analysis", { table: "analytics.orders" }),
      node("exceptions", "quarantine", "Review exceptions", 244, 300, "Keep rejected rows for review", { queue: "Data quality", priority: "high" }),
      node("report", "report", "Build report", 464, 480, "Make the numbers useful", { report: "Weekly sales" })
    ], [
      route("source-to-clean", "source", "rows", "clean"),
      route("clean-to-validate", "clean", "clean", "validate"),
      route("valid-to-warehouse", "validate", "valid", "warehouse"),
      route("invalid-to-review", "validate", "invalid", "exceptions", "in", [
        { id: "data-record-exceptions", type: "record-transition", values: { message: "Record invalid weekly orders for the data quality review queue." } }
      ]),
      route("warehouse-to-report", "warehouse", "loaded", "report")
    ])
  },
  {
    id: "support-triage", title: "Support triage", category: "Customer support", accent: "#7bc2a8",
    description: "Give incoming requests a clear route, from an initial reply to specialist review and follow-up.",
    tips: [
      "Select the Urgent route to edit its notification; open Component library to add another effect.",
      "Select Triage request to see its two output ports.",
      "Edit the Workflow tab to rename this sample."
    ],
    schema: supportSchema,
    document: document("support-triage-draft", supportSchema.id, "Support triage", "Route customer requests to the right team and follow through to resolution.", "Customer success", [
      node("request", "request", "New request", 24, 90, "An email, chat, or form", { channel: "email" }),
      node("triage", "classify", "Triage request", 244, 90, "Find the right next step", {}, ["Identify the issue"]),
      node("reply", "reply", "Prepare reply", 464, 90, "Help with common questions", { team: "Customer success" }),
      node("specialist", "escalate", "Specialist review", 244, 300, "Bring in the right expertise", { team: "Technical support", priority: "high" }, ["Capture reproduction steps"]),
      node("follow-up", "follow-up", "Follow up", 464, 300, "Check that it worked", { template: "Resolution confirmation" }),
      node("close", "close", "Close request", 464, 480, "Record a clear outcome", { outcome: "resolved" })
    ], [
      route("request-to-triage", "request", "received", "triage"),
      route("standard-to-reply", "triage", "standard", "reply"),
      route("urgent-to-specialist", "triage", "urgent", "specialist", "in", [
        { id: "support-notify-specialist", type: "send-notification", values: { recipient: "Technical support", message: "An urgent request is ready for specialist review." } }
      ]),
      route("reply-to-follow-up", "reply", "ready", "follow-up"),
      route("specialist-to-follow-up", "specialist", "resolved", "follow-up"),
      route("follow-up-to-close", "follow-up", "confirmed", "close")
    ])
  }
];

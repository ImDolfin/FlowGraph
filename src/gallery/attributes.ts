import type { GalleryAttribute } from "./types.js";

const attributes: readonly GalleryAttribute[] = [
  {
    "name": "BoxGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Conditional Details/Hidden Group",
      "showLabel": true,
      "centerLabel": false
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "showLabel": {
        "label": "Show Label",
        "type": "boolean",
        "nullable": false
      },
      "centerLabel": {
        "label": "Center Label",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "DelayedProperty",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": [
      "text"
    ]
  },
  {
    "name": "DetailedInfoBox",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "message": "Use this field for the guidance shown to a learner.",
      "details": "Keep instructions short and specific to the current workflow step."
    },
    "parameters": {
      "message": {
        "label": "Message",
        "type": "string",
        "nullable": false
      },
      "details": {
        "label": "Details",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "DisableIf",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "fieldName": "ShowAdvanced",
      "value": null
    },
    "parameters": {
      "fieldName": {
        "label": "Field Name",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "DisplayAsString",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "overflow": true,
      "fontSize": 14,
      "textAlignment": "Center"
    },
    "parameters": {
      "overflow": {
        "label": "Overflow",
        "type": "boolean",
        "nullable": false
      },
      "fontSize": {
        "label": "Font Size",
        "type": "number",
        "nullable": false,
        "min": 0
      },
      "textAlignment": {
        "label": "Text Alignment",
        "type": "string",
        "nullable": false,
        "options": [
          "Left",
          "Center",
          "Right"
        ]
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "EnableGUI",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [
      {
        "value": false,
        "path": [
          "readOnly"
        ]
      }
    ],
    "priority": 100,
    "controls": []
  },
  {
    "name": "EnableIf",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "fieldName": "ShowAdvanced",
      "value": null
    },
    "parameters": {
      "fieldName": {
        "label": "Field Name",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "EnumOptions",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "enumType": "GalleryChoices",
      "options": [
        {
          "name": "One",
          "value": "One",
          "label": "One"
        },
        {
          "name": "Two",
          "value": "Two",
          "label": "Two"
        },
        {
          "name": "Three",
          "value": "Three",
          "label": "Three"
        },
        {
          "name": "Four",
          "value": "Four",
          "label": "Four"
        },
        {
          "name": "Five",
          "value": "Five",
          "label": "Five"
        },
        {
          "name": "Six",
          "value": "Six",
          "label": "Six"
        },
        {
          "name": "Seven",
          "value": "Seven",
          "label": "Seven"
        },
        {
          "name": "Eight",
          "value": "Eight",
          "label": "Eight"
        },
        {
          "name": "Nine",
          "value": "Nine",
          "label": "Nine"
        }
      ]
    },
    "parameters": {
      "enumType": {
        "label": "Enum Type",
        "type": "string",
        "nullable": false
      },
      "options": {
        "label": "Options",
        "type": "array",
        "nullable": false,
        "itemDefault": {
          "name": "One",
          "value": "One",
          "label": "One"
        }
      }
    },
    "effects": [
      { "path": ["options", "kind"], "value": "static" },
      { "path": ["options", "items"], "parameter": "options" }
    ],
    "controls": [
      "select"
    ]
  },
  {
    "name": "EnumPaging",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": [
      "select"
    ]
  },
  {
    "name": "EnumToggleButtons",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": [
      "select"
    ]
  },
  {
    "name": "FoldoutGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Text Content",
      "expanded": false
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "expanded": {
        "label": "Expanded",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "GraphDisplay",
    "scopes": [
      "component"
    ],
    "repeatable": false,
    "values": {
      "titleField": null,
      "subtitleField": null,
      "badgeFields": [],
      "color": "#65788f"
    },
    "parameters": {
      "titleField": {
        "label": "Title Field",
        "type": "optional",
        "nullable": true,
        "reference": "field"
      },
      "subtitleField": {
        "label": "Subtitle Field",
        "type": "optional",
        "nullable": true,
        "reference": "field"
      },
      "badgeFields": {
        "label": "Badge Fields",
        "type": "array",
        "nullable": false,
        "itemDefault": "",
        "reference": "field"
      },
      "color": {
        "label": "Color",
        "type": "string",
        "nullable": false,
        "format": "color"
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "GUIColor",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "color": "#61f3ff"
    },
    "parameters": {
      "color": {
        "label": "Color",
        "type": "string",
        "nullable": false,
        "format": "color"
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "HideIf",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "fieldName": "ShowAdvanced",
      "value": null
    },
    "parameters": {
      "fieldName": {
        "label": "Field Name",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "HideIfGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Conditional Details",
      "condition": "ShowAdvanced",
      "value": null
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "condition": {
        "label": "Condition",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "HideInInspector",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": []
  },
  {
    "name": "HideLabel",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": []
  },
  {
    "name": "HorizontalGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Range Bounds",
      "width": 0.5,
      "marginLeft": 0,
      "marginRight": 0,
      "gap": 8,
      "title": "Range Bounds"
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "width": {
        "label": "Width",
        "type": "number",
        "nullable": false
      },
      "marginLeft": {
        "label": "Margin Left",
        "type": "number",
        "nullable": false
      },
      "marginRight": {
        "label": "Margin Right",
        "type": "number",
        "nullable": false
      },
      "gap": {
        "label": "Gap",
        "type": "number",
        "nullable": false
      },
      "title": {
        "label": "Title",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "Indent",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "indent": 1
    },
    "parameters": {
      "indent": {
        "label": "Indent",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "InfoBox",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "message": "This field keeps a fixed editor height.",
      "messageType": "Warning"
    },
    "parameters": {
      "message": {
        "label": "Message",
        "type": "string",
        "nullable": false
      },
      "messageType": {
        "label": "Message Type",
        "type": "string",
        "nullable": false,
        "options": [
          "None",
          "Info",
          "Warning",
          "Error"
        ]
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "InspectorAction",
    "scopes": [
      "component"
    ],
    "repeatable": true,
    "values": {
      "label": "Copy Computed Label",
      "action": "CopyValue",
      "dataField": "ComputedLabel",
      "description": "Copy the computed fixture value to the clipboard.",
      "requiresValue": true,
      "requiresDefaultValue": false
    },
    "parameters": {
      "label": {
        "label": "Label",
        "type": "string",
        "nullable": false
      },
      "action": {
        "label": "Action",
        "type": "string",
        "nullable": false,
        "options": [
          "CopyValue",
          "FocusNode",
          "ResetValue"
        ]
      },
      "dataField": {
        "label": "Data Field",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "description": {
        "label": "Description",
        "type": "string",
        "nullable": false
      },
      "requiresValue": {
        "label": "Requires Value",
        "type": "boolean",
        "nullable": false
      },
      "requiresDefaultValue": {
        "label": "Requires Default Value",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "LabelText",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "text": "Locked Guidance"
    },
    "parameters": {
      "text": {
        "label": "Text",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [
      {
        "parameter": "text",
        "path": [
          "label"
        ]
      }
    ],
    "controls": []
  },
  {
    "name": "MaxValue",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "maximum": 10
    },
    "parameters": {
      "maximum": {
        "label": "Maximum",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [
      {
        "parameter": "maximum",
        "path": [
          "value",
          "maximum"
        ]
      }
    ],
    "controls": [
      "number",
      "range"
    ]
  },
  {
    "name": "MinValue",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimum": 0
    },
    "parameters": {
      "minimum": {
        "label": "Minimum",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [
      {
        "parameter": "minimum",
        "path": [
          "value",
          "minimum"
        ]
      }
    ],
    "controls": [
      "number",
      "range"
    ]
  },
  {
    "name": "MultiLineProperty",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "lines": 4
    },
    "parameters": {
      "lines": {
        "label": "Lines",
        "type": "number",
        "nullable": false,
        "min": 0
      }
    },
    "effects": [],
    "controls": [
      "text"
    ]
  },
  {
    "name": "ProgressBar",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimum": 0,
      "maximum": 5,
      "red": 0.38,
      "green": 0.95,
      "blue": 1,
      "height": 18,
      "segmented": true,
      "drawValueLabel": true
    },
    "parameters": {
      "minimum": {
        "label": "Minimum",
        "type": "number",
        "nullable": false
      },
      "maximum": {
        "label": "Maximum",
        "type": "number",
        "nullable": false
      },
      "red": {
        "label": "Red",
        "type": "number",
        "nullable": false,
        "min": 0,
        "max": 1
      },
      "green": {
        "label": "Green",
        "type": "number",
        "nullable": false,
        "min": 0,
        "max": 1
      },
      "blue": {
        "label": "Blue",
        "type": "number",
        "nullable": false,
        "min": 0,
        "max": 1
      },
      "height": {
        "label": "Height",
        "type": "number",
        "nullable": false,
        "min": 0
      },
      "segmented": {
        "label": "Segmented",
        "type": "boolean",
        "nullable": false
      },
      "drawValueLabel": {
        "label": "Draw Value Label",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": [
      "number",
      "range"
    ]
  },
  {
    "name": "PropertyOrder",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "order": -10
    },
    "parameters": {
      "order": {
        "label": "Order",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [
      {
        "parameter": "order",
        "path": [
          "order"
        ]
      }
    ],
    "controls": []
  },
  {
    "name": "PropertyRange",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimum": 0,
      "maximum": 5
    },
    "parameters": {
      "minimum": {
        "label": "Minimum",
        "type": "number",
        "nullable": false
      },
      "maximum": {
        "label": "Maximum",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [
      {
        "value": "range",
        "path": [
          "control"
        ]
      },
      {
        "parameter": "minimum",
        "path": [
          "value",
          "minimum"
        ]
      },
      {
        "parameter": "maximum",
        "path": [
          "value",
          "maximum"
        ]
      }
    ],
    "controls": [
      "number",
      "range"
    ]
  },
  {
    "name": "PropertySpace",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "spaceBefore": 62,
      "spaceAfter": 0
    },
    "parameters": {
      "spaceBefore": {
        "label": "Space Before",
        "type": "number",
        "nullable": false,
        "min": 0
      },
      "spaceAfter": {
        "label": "Space After",
        "type": "number",
        "nullable": false,
        "min": 0
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "PropertyTooltip",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "tooltip": "Explains the active lower numeric bound."
    },
    "parameters": {
      "tooltip": {
        "label": "Tooltip",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "ReadOnly",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [
      {
        "value": true,
        "path": [
          "readOnly"
        ]
      }
    ],
    "controls": []
  },
  {
    "name": "Required",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "message": "Required Text must be provided."
    },
    "parameters": {
      "message": {
        "label": "Message",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [
      {
        "value": true,
        "path": [
          "required"
        ]
      },
      {
        "parameter": "message",
        "path": [
          "requiredMessage"
        ]
      }
    ],
    "controls": []
  },
  {
    "name": "RequiredListLength",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimumLength": 1,
      "maximumLength": 2
    },
    "parameters": {
      "minimumLength": {
        "label": "Minimum Length",
        "type": "number",
        "nullable": false,
        "min": 0
      },
      "maximumLength": {
        "label": "Maximum Length",
        "type": "number",
        "nullable": false,
        "min": 0
      }
    },
    "effects": [
      {
        "parameter": "minimumLength",
        "path": [
          "value",
          "minItems"
        ]
      },
      {
        "parameter": "maximumLength",
        "path": [
          "value",
          "maxItems"
        ]
      }
    ],
    "controls": [
      "string-list",
      "multiselect"
    ]
  },
  {
    "name": "SelectionList",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "storesUnselectedValues": true
    },
    "parameters": {
      "storesUnselectedValues": {
        "label": "Stores Unselected Values",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": [
      "string-list",
      "multiselect"
    ]
  },
  {
    "name": "ShowIf",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "fieldName": "ShowAdvanced",
      "value": null
    },
    "parameters": {
      "fieldName": {
        "label": "Field Name",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "ShowIfGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Conditional Details",
      "condition": "ShowAdvanced",
      "value": true
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "condition": {
        "label": "Condition",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "value": {
        "label": "Match value",
        "type": "optional",
        "nullable": true
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "SuffixLabel",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "label": "seconds",
      "overlay": true
    },
    "parameters": {
      "label": {
        "label": "Label",
        "type": "string",
        "nullable": false
      },
      "overlay": {
        "label": "Overlay",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "TabGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Fixture Tabs",
      "tabName": "Summary",
      "useFixedHeight": true,
      "order": 80,
      "hideTabGroupIfTabGroupOnlyHasOneTab": false,
      "paddingless": true,
      "textColor": "#61f3ff"
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "tabName": {
        "label": "Tab Name",
        "type": "string",
        "nullable": false
      },
      "useFixedHeight": {
        "label": "Use Fixed Height",
        "type": "boolean",
        "nullable": false
      },
      "order": {
        "label": "Order",
        "type": "number",
        "nullable": false
      },
      "hideTabGroupIfTabGroupOnlyHasOneTab": {
        "label": "Hide Tab Group If Tab Group Only Has One Tab",
        "type": "boolean",
        "nullable": false
      },
      "paddingless": {
        "label": "Paddingless",
        "type": "boolean",
        "nullable": false
      },
      "textColor": {
        "label": "Text Color",
        "type": "string",
        "nullable": false,
        "format": "color"
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "TextArea",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimumLines": 4,
      "maximumLines": 8
    },
    "parameters": {
      "minimumLines": {
        "label": "Minimum Lines",
        "type": "number",
        "nullable": false,
        "min": 0
      },
      "maximumLines": {
        "label": "Maximum Lines",
        "type": "number",
        "nullable": false,
        "min": 0
      }
    },
    "effects": [],
    "controls": [
      "text"
    ]
  },
  {
    "name": "Title",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "title": "Learner Guidance",
      "subtitle": "Content shown during this workflow step.",
      "titleAlignment": "Left",
      "bold": true,
      "horizontalLine": true
    },
    "parameters": {
      "title": {
        "label": "Title",
        "type": "string",
        "nullable": false
      },
      "subtitle": {
        "label": "Subtitle",
        "type": "string",
        "nullable": false
      },
      "titleAlignment": {
        "label": "Title Alignment",
        "type": "string",
        "nullable": false,
        "options": [
          "Left",
          "Centered",
          "Right"
        ]
      },
      "bold": {
        "label": "Bold",
        "type": "boolean",
        "nullable": false
      },
      "horizontalLine": {
        "label": "Horizontal Line",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "TitleGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Read-only Values",
      "subtitle": "Values generated or locked by runtime.",
      "titleAlignment": "Centered",
      "horizontalLine": true,
      "boldTitle": true,
      "indent": true
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "subtitle": {
        "label": "Subtitle",
        "type": "string",
        "nullable": false
      },
      "titleAlignment": {
        "label": "Title Alignment",
        "type": "string",
        "nullable": false,
        "options": [
          "Left",
          "Centered",
          "Right"
        ]
      },
      "horizontalLine": {
        "label": "Horizontal Line",
        "type": "boolean",
        "nullable": false
      },
      "boldTitle": {
        "label": "Bold Title",
        "type": "boolean",
        "nullable": false
      },
      "indent": {
        "label": "Indent",
        "type": "boolean",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "ToggleGroup",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "groupId": "ShowAdvanced",
      "toggleMember": "ShowAdvanced",
      "title": "Advanced Options"
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      },
      "toggleMember": {
        "label": "Toggle Member",
        "type": "string",
        "nullable": false,
        "reference": "field"
      },
      "title": {
        "label": "Title",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "ToggleLeft",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {},
    "parameters": {},
    "effects": [],
    "controls": [
      "boolean"
    ]
  },
  {
    "name": "TypeInfoBox",
    "scopes": [
      "component"
    ],
    "repeatable": true,
    "values": {
      "message": "Use this fixture to verify schema-driven field presentation."
    },
    "parameters": {
      "message": {
        "label": "Message",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "VerticalGroup",
    "scopes": [
      "field"
    ],
    "repeatable": true,
    "values": {
      "groupId": "Numeric Limits/Minimum"
    },
    "parameters": {
      "groupId": {
        "label": "Group Id",
        "type": "string",
        "nullable": false
      }
    },
    "effects": [],
    "controls": []
  },
  {
    "name": "Wrap",
    "scopes": [
      "field"
    ],
    "repeatable": false,
    "values": {
      "minimum": 0,
      "maximum": 5
    },
    "parameters": {
      "minimum": {
        "label": "Minimum",
        "type": "number",
        "nullable": false
      },
      "maximum": {
        "label": "Maximum",
        "type": "number",
        "nullable": false
      }
    },
    "effects": [],
    "controls": [
      "number",
      "range"
    ]
  }
];

/** Returns detached parameter/effect declarations for the metadata controls implemented by the package. */
export function getInspectorGalleryAttributes(): readonly GalleryAttribute[] { return structuredClone(attributes); }

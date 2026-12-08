import type { Condition, ValueBinding } from "../contracts/bindings.js";
import type { JsonObject, JsonValue } from "../contracts/json.js";
import { cloneJson } from "../contracts/serialization.js";
import { equalJson, readPath } from "./json-path.js";

/** Captured roots for declarative bindings; absent roots remain missing rather than null. */
export interface BindingContext {
  readonly document?: unknown;
  readonly target?: unknown;
  readonly selection?: unknown;
  readonly panel?: unknown;
}

/** Resolves exact paths and finite compositions without scripts, coercion or prototype lookup. */
export function resolveBinding(binding: ValueBinding, context: BindingContext): { found: boolean; value?: JsonValue } {
  if (binding.source === "literal") {
    return { found: true, value: cloneJson(binding.value) };
  }

  if (binding.source === "array") {
    const values: JsonValue[] = [];
    for (const item of binding.items) {
      const resolved = resolveBinding(item, context);
      if (!resolved.found) {
        return { found: false };
      }

      values.push(resolved.value!);
    }

    return { found: true, value: values };
  }

  if (binding.source === "object") {
    const values: Record<string, JsonValue> = {};
    for (const [key, item] of Object.entries(binding.properties)) {
      const resolved = resolveBinding(item, context);
      if (!resolved.found) {
        return { found: false };
      }

      Object.defineProperty(values, key, {
        value: resolved.value!,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    return { found: true, value: values as JsonObject };
  }

  if (!Object.hasOwn(context, binding.source) || context[binding.source] === undefined) {
    return { found: false };
  }

  const result = readPath(context[binding.source], binding.path);

  return result.found ? { found: true, value: cloneJson(result.value!) } : result;
}

/** Evaluates structural comparisons; omitted conditions allow the associated presentation or action. */
export function matchesCondition(condition: Condition | undefined, context: BindingContext): boolean {
  if (!condition) {
    return true;
  }

  if (condition.kind === "all") {
    return condition.conditions.every((item) => matchesCondition(item, context));
  }

  if (condition.kind === "any") {
    return condition.conditions.some((item) => matchesCondition(item, context));
  }

  if (condition.kind === "not") {
    return !matchesCondition(condition.condition, context);
  }

  if (condition.kind !== "compare") {
    throw new TypeError("Unknown condition kind.");
  }

  const resolved = resolveBinding(condition.input, context);
  if (condition.operator === "exists") {
    return resolved.found;
  }

  if (condition.operator === "truthy") {
    return resolved.found && Boolean(resolved.value);
  }

  if (condition.operator === "equals") {
    return resolved.found && equalJson(resolved.value, condition.value);
  }

  if (condition.operator === "not-equals") {
    return !resolved.found || !equalJson(resolved.value, condition.value);
  }

  throw new TypeError("Unknown condition operator.");
}

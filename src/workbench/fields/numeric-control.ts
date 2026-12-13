import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT, HTML_TAG, INPUT_TYPE, PERCENT_PER_UNIT } from "../ui/runtime-values.js";
import { FIELD_CLASSES, FIELD_STYLE_PROPERTY } from "./dom-hooks.js";
import { FIELD_CONTROL, VALUE_TYPE } from "../../contracts/index.js";
import { normalizeNumber, progressOptions } from "./metadata.js";
import { type ControlContext } from "./control-context.js";
import { bindCommit } from "./text-control.js";

const MAX_PROGRESS_SEGMENTS = 100;

const NUMBER_INPUT_STEP = { integer: "1", any: "any" } as const;

/** Creates a bounded numeric input and its optional slider or progress display. */
export function createNumericControl(context: ControlContext): HTMLElement {
  const { options, field, value, commit, element, labelControl } = context;
  const input = labelControl(element(HTML_TAG.input));
  input.type = INPUT_TYPE.number;
  input.value = typeof value === "number" ? String(value) : "";
  if (field.value.type === VALUE_TYPE.number) {
    if (field.value.minimum !== undefined) {
      input.min = String(field.value.minimum);
    }

    if (field.value.maximum !== undefined) {
      input.max = String(field.value.maximum);
    }

    input.step = field.value.integer ? NUMBER_INPUT_STEP.integer : NUMBER_INPUT_STEP.any;
  }

  const save = () => {
    if (!input.value.trim() || !Number.isFinite(Number(input.value))) {
      options.error("Enter a finite number.");
      return false;
    }

    try {
      const number = Number(input.value);
      return commit(options.rawNumber ? number : normalizeNumber(field, number));
    } catch (failure) {
      options.error(failure instanceof Error ? failure.message : String(failure));
      return false;
    }
  };

  bindCommit(input, field, save);
  const wrapper = element(HTML_TAG.div, FIELD_CLASSES.numeric);
  wrapper.append(input);
  appendNumericSlider(context, input, save, wrapper);
  appendNumericProgress(context, wrapper);

  return wrapper;
}

function appendNumericSlider(context: ControlContext, input: HTMLInputElement, save: () => void, wrapper: HTMLElement): void {
  const { field, element } = context;
  if (
    field.control === FIELD_CONTROL.range &&
    field.value.type === VALUE_TYPE.number &&
    field.value.minimum !== undefined &&
    field.value.maximum !== undefined &&
    field.value.maximum > field.value.minimum
  ) {
    const slider = element(HTML_TAG.input);
    slider.type = INPUT_TYPE.range;
    slider.min = input.min;
    slider.max = input.max;
    slider.step = input.step;
    slider.value = input.value;
    slider.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} slider`);
    // Mirror the drag in the number input and commit when the slider fires change.
    slider.addEventListener(DOM_EVENT.input, () => {
      input.value = slider.value;
    });
    slider.addEventListener(DOM_EVENT.change, save);
    wrapper.append(slider);
  }
}

function appendNumericProgress(context: ControlContext, wrapper: HTMLElement): void {
  const { field, value, element } = context;
  const progress = progressOptions(field);
  if (progress) {
    const meter = element(HTML_TAG.div, FIELD_CLASSES.progress);
    meter.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.progressbar);
    meter.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} progress`);
    meter.setAttribute(ARIA_ATTRIBUTE.valueMin, String(progress.minimum));
    meter.setAttribute(ARIA_ATTRIBUTE.valueMax, String(progress.maximum));
    meter.setAttribute(ARIA_ATTRIBUTE.valueNow, String(value ?? progress.minimum));
    const fill = element(HTML_TAG.div, FIELD_CLASSES.progressFill);
    const amount = typeof value === "number" ? value : progress.minimum;
    // Measure from the declared minimum and clamp the fill to the track for out-of-range authored values.
    const percent = Math.min(
      PERCENT_PER_UNIT,
      Math.max(0, ((amount - progress.minimum) / (progress.maximum - progress.minimum)) * PERCENT_PER_UNIT),
    );
    fill.style.width = `${percent}%`;
    if (progress.color) {
      fill.style.background = progress.color;
    }

    meter.style.height = `${progress.height}px`;
    meter.classList.toggle(FIELD_CLASSES.progressSegmented, progress.segmented);
    // Start with roughly one segment per unit and cap the count to keep wide ranges readable.
    const segments = Math.min(MAX_PROGRESS_SEGMENTS, Math.max(1, Math.round(progress.maximum - progress.minimum)));
    meter.style.setProperty(FIELD_STYLE_PROPERTY.progressSegmentSize, `${PERCENT_PER_UNIT / segments}%`);
    meter.append(fill);
    if (progress.drawValueLabel) {
      const text = element(HTML_TAG.span);
      text.textContent = String(amount);
      meter.append(text);
    }

    wrapper.append(meter);
  }
}

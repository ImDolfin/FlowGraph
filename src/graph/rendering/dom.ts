/** Keeps already-correct children attached so selection renders preserve focus and element identity. */
export function orderChildren(parent: Element, children: readonly Element[]): void {
  let current = parent.firstElementChild;
  for (const child of children) {
    if (child !== current) {
      parent.insertBefore(child, current);
    }

    // Advance from the child's final position, which may have changed after insertion.
    current = child.nextElementSibling;
  }
}

/** Updates text only when it differs, avoiding gratuitous text-node replacement. */
export function setText(element: Element, value: string): void {
  if (element.textContent !== value) {
    element.textContent = value;
  }
}

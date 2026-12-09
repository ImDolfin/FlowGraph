import type { Point } from "../../../contracts/index.js";
import type { GraphRect } from "../geometry.js";

/** Inputs for a cardinal route through a freely attached steering disk. */
export interface OrthogonalGuideRequest {
  /** Exact real output anchor. */
  readonly start: Point;
  /** Exact real input anchor. */
  readonly end: Point;
  /** Clear outward output gate. */
  readonly exit: Point;
  /** Clear incoming input gate. */
  readonly entry: Point;
  /** Optional authored circle center; omit for an unconstrained automatic route. */
  readonly center?: Point;
  /** Closed disk radius in world units. */
  readonly radius: number;
  /** Inflated card rectangles used for planning. */
  readonly obstacles: readonly GraphRect[];
  /** Output card rectangle whose terminal portal may cross its own interior. */
  readonly source?: GraphRect;
  /** Input card rectangle whose terminal portal may cross its own interior. */
  readonly target?: GraphRect;
  /** Additional deterministic soft cost for shared corridors. */
  readonly penalty?: (points: readonly Point[]) => number;
}

/** Actual closest contact between a cardinal line and the steering circle. */
export interface OrthogonalContact {
  /** Point on the rendered line. */
  readonly point: Point;
  /** Index of the line's ending vertex. */
  readonly segment: number;
  /** Fraction along that line. */
  readonly amount: number;
  /** Distance from the authored circle center. */
  readonly distance: number;
}

/** Tolerance for route coordinates and intersection checks. */
export const EPSILON = 1e-7;

/** Additional travel cost for a cardinal direction change. */
export const BEND_COST = 24;

/** Cardinal direction order used for bend checks and search states. */
export const HEADING = { right: 0, down: 1, left: 2, up: 3, invalid: -1 } as const;

/** Number of valid cardinal headings. */
export const HEADING_COUNT = 4;

/** Finds the closest point on an orthogonal polyline.
 * @param points Ordered line vertices.
 * @param center Steering circle center.
 * @returns The closest line contact, or undefined for an empty line.
 */
export function orthogonalContact(points: readonly Point[], center: Point): OrthogonalContact | undefined {
  let best: OrthogonalContact | undefined;
  for (let index = 1; index < points.length; ++index) {
    const from = points[index - 1];
    const to = points[index];
    // Clamping each coordinate gives the nearest point because one axis is fixed.
    const point = {
      x: Math.max(Math.min(from.x, to.x), Math.min(center.x, Math.max(from.x, to.x))),
      y: Math.max(Math.min(from.y, to.y), Math.min(center.y, Math.max(from.y, to.y))),
    };
    const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    if (!best || distance < best.distance) {
      best = {
        point,
        distance,
        segment: index,
        amount: length ? (Math.abs(point.x - from.x) + Math.abs(point.y - from.y)) / length : 0,
      };
    }
  }

  return best;
}

/** Validates cardinal geometry, real port directions, disk contact and card clearance.
 * @param points Full output-to-input polyline.
 * @param request Current gates, cards and steering disk.
 * @returns Whether this is a clear route with free disk attachment.
 */
export function validOrthogonalGuide(points: readonly Point[], request: OrthogonalGuideRequest): boolean {
  const contact = request.center ? orthogonalContact(points, request.center) : undefined;
  if (
    points.length < 2 ||
    (request.center && (!contact || contact.distance > request.radius + EPSILON)) ||
    direction(points[0], points[1]) !== HEADING.right ||
    direction(points[points.length - 2], points[points.length - 1]) !== HEADING.right
  ) {
    return false;
  }

  let previous: number = HEADING.right;
  for (let index = 1; index < points.length; ++index) {
    const heading = direction(points[index - 1], points[index]);
    if (heading < 0 || opposite(previous, heading)) {
      return false;
    }

    for (const card of request.obstacles) {
      // Only the first or last segment may pass through its own port card.
      if ((index === 1 && card === request.source) || (index === points.length - 1 && card === request.target)) {
        continue;
      }

      if (hits(points[index - 1], points[index], card)) {
        return false;
      }
    }

    previous = heading;
  }

  return true;
}

/** Resolves a segment's cardinal heading or marks it invalid. */
export function direction(start: Point, end: Point): number {
  if (start.y === end.y && start.x !== end.x) {
    return end.x > start.x ? HEADING.right : HEADING.left;
  }

  return start.x === end.x && start.y !== end.y ? (end.y > start.y ? HEADING.down : HEADING.up) : HEADING.invalid;
}

/** Checks whether two cardinal headings reverse one another. */
export function opposite(first: number, second: number): boolean {
  return first >= 0 && second >= 0 && (first + HEADING_COUNT / 2) % HEADING_COUNT === second;
}

/** Measures whole-route Manhattan length plus the planner's cardinal bend cost.
 * @param points Ordered full-route vertices.
 * @returns The same geometric cost used for candidate selection and retention.
 */
export function orthogonalPathCost(points: readonly Point[]): number {
  let cost = 0;
  let previous: number = HEADING.invalid;
  for (let index = 1; index < points.length; ++index) {
    const heading = direction(points[index - 1], points[index]);
    cost += Math.abs(points[index].x - points[index - 1].x) + Math.abs(points[index].y - points[index - 1].y);
    if (previous >= 0 && previous !== heading) {
      cost += BEND_COST;
    }

    previous = heading;
  }

  return cost;
}

/** Removes duplicate and collinear route points. */
export function simplify(input: readonly Point[]): Point[] {
  const points = input.filter((point, index) => !index || point.x !== input[index - 1].x || point.y !== input[index - 1].y);
  return points
    .filter(
      (point, index) =>
        !index ||
        index === points.length - 1 ||
        !(
          (points[index - 1].x === point.x &&
            point.x === points[index + 1].x &&
            (point.y - points[index - 1].y) * (points[index + 1].y - point.y) >= 0) ||
          (points[index - 1].y === point.y &&
            point.y === points[index + 1].y &&
            (point.x - points[index - 1].x) * (points[index + 1].x - point.x) >= 0)
        ),
    )
    .map((point) => ({ ...point }));
}

/** Checks whether a point is strictly inside a route obstacle. */
export function inside(point: Point, card: GraphRect): boolean {
  return (
    point.x > card.left + EPSILON &&
    point.x < card.left + card.width - EPSILON &&
    point.y > card.top + EPSILON &&
    point.y < card.top + card.height - EPSILON
  );
}

/** Checks whether a cardinal segment crosses a card interior. */
export function hits(start: Point, end: Point, card: GraphRect): boolean {
  if (start.y === end.y) {
    return (
      start.y > card.top + EPSILON &&
      start.y < card.top + card.height - EPSILON &&
      Math.max(start.x, end.x) > card.left + EPSILON &&
      Math.min(start.x, end.x) < card.left + card.width - EPSILON
    );
  }

  return (
    start.x > card.left + EPSILON &&
    start.x < card.left + card.width - EPSILON &&
    Math.max(start.y, end.y) > card.top + EPSILON &&
    Math.min(start.y, end.y) < card.top + card.height - EPSILON
  );
}

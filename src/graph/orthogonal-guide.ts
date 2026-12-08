import type { Point } from "../contracts/document.js";
import { ROUTE_AXIS, type GraphRect } from "./geometry.js";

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

const EPSILON = 1e-7;
const BEND_COST = 24;
const DIRECT_ROUTE_BEND_ALLOWANCE = 2;
const SEARCH_OBSTACLE_LIMIT = 64;
const OUTER_DETOUR_MARGIN = 24;

const HEADING = { right: 0, down: 1, left: 2, up: 3, invalid: -1 } as const;
const HEADING_COUNT = 4;
const CONTACT_STATES_PER_HEADING = 2;
const STATES_PER_VERTEX = HEADING_COUNT * CONTACT_STATES_PER_HEADING;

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

/** Plans one cardinal line whose only constrained headings belong to the real ports.
 * @param request Gates, cards, steering disk and optional soft corridor cost.
 * @returns A clear output-to-input line, or undefined when the bounded search cannot find one.
 */
export function planOrthogonalGuide(request: OrthogonalGuideRequest): readonly Point[] | undefined {
  const { start, end, exit, entry, center, radius, obstacles } = request;
  const nearest = [...obstacles]
    .sort((a, b) => rectangleDistance(a, exit, entry, center) - rectangleDistance(b, exit, entry, center))
    .slice(0, SEARCH_OBSTACLE_LIMIT);
  const { xs, ys } = guideAxes(request, nearest);

  let best: readonly Point[] | undefined;
  let bestCost = Infinity;
  let bestContact = -Infinity;
  const consider = (input: readonly Point[]): void => {
    const points = simplify(input);
    if (!validOrthogonalGuide(points, request)) {
      return;
    }

    const cost = orthogonalPathCost(points) + (request.penalty?.(points) ?? 0);
    const quality = center ? contactQuality(points, center, radius) : 0;
    if (cost < bestCost - EPSILON || (Math.abs(cost - bestCost) <= EPSILON && quality > bestContact + EPSILON)) {
      best = points;
      bestCost = cost;
      bestContact = quality;
    }
  };

  const contacts = considerGuideCandidates(request, xs, ys, consider);
  const minimum = Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
  if (best && bestCost <= minimum + BEND_COST * DIRECT_ROUTE_BEND_ALLOWANCE + EPSILON) {
    return best;
  }

  const vertices = guideSearchVertices(request, nearest, contacts);
  const searched = search(vertices, request);
  if (searched) {
    consider([start, ...searched, end]);
  }

  return best;
}

function guideAxes(
  request: OrthogonalGuideRequest,
  nearest: readonly GraphRect[],
): { xs: Set<number>; ys: Set<number> } {
  const { exit, entry, center, radius } = request;
  const xs = new Set([
    ...(center ? [] : [exit.x / 2 + entry.x / 2]),
    exit.x,
    entry.x,
    ...(center ? [center.x, center.x - radius, center.x + radius] : []),
  ]);
  const ys = new Set([
    ...(center ? [] : [exit.y / 2 + entry.y / 2]),
    exit.y,
    entry.y,
    ...(center ? [center.y, center.y - radius, center.y + radius] : []),
  ]);
  for (const card of nearest) {
    for (const x of [card.left, card.left + card.width]) {
      xs.add(x);
    }

    for (const y of [card.top, card.top + card.height]) {
      ys.add(y);
    }
  }

  return { xs, ys };
}

function considerGuideCandidates(
  request: OrthogonalGuideRequest,
  xs: ReadonlySet<number>,
  ys: ReadonlySet<number>,
  consider: (points: readonly Point[]) => void,
): readonly Point[] {
  const { start, end, exit, entry, center, radius } = request;
  for (const x of xs) {
    consider([start, exit, { x, y: exit.y }, { x, y: entry.y }, entry, end]);
  }

  for (const y of ys) {
    consider([start, exit, { x: exit.x, y }, { x: entry.x, y }, entry, end]);
  }

  const guideXs = center ? [exit.x, entry.x, center.x, center.x - radius, center.x + radius] : [];
  const guideYs = center ? [exit.y, entry.y, center.y, center.y - radius, center.y + radius] : [];
  for (const x of guideXs) {
    for (const y of guideYs) {
      consider([start, exit, { x, y: exit.y }, { x, y }, { x: entry.x, y }, entry, end]);
      consider([start, exit, { x: exit.x, y }, { x, y }, { x, y: entry.y }, entry, end]);
    }
  }

  const contacts = guideContacts(center, radius, xs, ys);
  for (const contact of contacts) {
    const first = [
      [exit, { x: contact.x, y: exit.y }, contact],
      [exit, { x: exit.x, y: contact.y }, contact],
    ];
    const second = [
      [contact, { x: entry.x, y: contact.y }, entry],
      [contact, { x: contact.x, y: entry.y }, entry],
    ];
    for (const before of first) {
      for (const after of second) {
        consider([start, ...before, ...after.slice(1), end]);
      }
    }
  }

  return contacts;
}

function guideContacts(
  center: Point | undefined,
  radius: number,
  xs: ReadonlySet<number>,
  ys: ReadonlySet<number>,
): Point[] {
  const contacts = center ? [{ ...center }] : [];
  for (const x of center ? xs : []) {
    if (center && Math.abs(x - center.x) <= radius) {
      const reach = radius ? radius * Math.sqrt(Math.max(0, 1 - ((x - center.x) / radius) ** 2)) : 0;
      contacts.push({ x, y: center.y }, { x, y: center.y - reach }, { x, y: center.y + reach });
    }
  }

  for (const y of center ? ys : []) {
    if (center && Math.abs(y - center.y) <= radius) {
      const reach = radius ? radius * Math.sqrt(Math.max(0, 1 - ((y - center.y) / radius) ** 2)) : 0;
      contacts.push({ x: center.x, y }, { x: center.x - reach, y }, { x: center.x + reach, y });
    }
  }

  for (const x of center ? [-1, 1] : []) {
    for (const y of [-1, 1]) {
      contacts.push({ x: center!.x + (x * radius) / Math.SQRT2, y: center!.y + (y * radius) / Math.SQRT2 });
    }
  }

  return contacts;
}

function guideSearchVertices(
  request: OrthogonalGuideRequest,
  nearest: readonly GraphRect[],
  contacts: readonly Point[],
): readonly Point[] {
  const { exit, entry, center, radius, obstacles } = request;
  const outerYs = [
    Math.min(exit.y, entry.y, ...(center ? [center.y - radius] : [])) - OUTER_DETOUR_MARGIN,
    Math.max(exit.y, entry.y, ...(center ? [center.y + radius] : [])) + OUTER_DETOUR_MARGIN,
  ];
  const outerXs = [exit.x, entry.x, ...(center ? [center.x - radius, center.x, center.x + radius] : [])];
  const candidates = unique([
    ...contacts,
    ...outerXs.flatMap((x) => outerYs.map((y) => ({ x, y }))),
    ...nearest.flatMap((card) => [
      { x: card.left, y: card.top },
      { x: card.left + card.width, y: card.top },
      { x: card.left, y: card.top + card.height },
      { x: card.left + card.width, y: card.top + card.height },
    ]),
  ]).filter((point) => (point.x !== exit.x || point.y !== exit.y) && (point.x !== entry.x || point.y !== entry.y));

  const vertices = [exit, entry, ...candidates].filter(
    (point, index) => index < 2 || !obstacles.some((card) => inside(point, card)),
  );
  return vertices;
}

function contactQuality(points: readonly Point[], center: Point, radius: number): number {
  let best = 0;
  for (let index = 1; index < points.length; ++index) {
    const from = points[index - 1];
    const to = points[index];
    const vertical = from.x === to.x;
    const offset = Math.abs(vertical ? from.x - center.x : from.y - center.y);
    if (offset > radius + EPSILON) {
      continue;
    }

    const axis = vertical ? ROUTE_AXIS.y : ROUTE_AXIS.x;
    const low = Math.min(from[axis], to[axis]);
    const high = Math.max(from[axis], to[axis]);
    const reach = radius ? radius * Math.sqrt(Math.max(0, 1 - (offset / radius) ** 2)) : 0;
    const coverage = Math.max(0, Math.min(high, center[axis] + reach) - Math.max(low, center[axis] - reach));
    const interior = Math.max(0, Math.min(center[axis] - low, high - center[axis], radius * 2));
    best = Math.max(best, coverage + interior);
  }

  return best;
}

interface SearchLink {
  readonly points: readonly Point[];
  readonly first: number;
  readonly last: number;
  readonly cost: number;
  readonly contact: boolean;
}

function search(vertices: readonly Point[], request: OrthogonalGuideRequest): readonly Point[] | undefined {
  const initiallyReached =
    !request.center ||
    (orthogonalContact([request.start, request.exit], request.center)?.distance ?? Infinity) <=
      request.radius + EPSILON;
  const origin = searchKey(0, HEADING.right, initiallyReached);
  const distances = new Map<number, number>([[origin, 0]]);
  const previous = new Map<number, { readonly state: number; readonly points: readonly Point[] }>();
  const open = new Set([origin]);
  const links = new Map<string, readonly SearchLink[]>();
  const closed = new Set<number>();
  const state = { distances, previous, open, links, closed };
  let goal = -1;
  let goalCost = Infinity;

  while (open.size) {
    const { current, score } = nextSearchState(open, distances, vertices, request.entry);
    if (goal >= 0 && score >= goalCost) {
      break;
    }

    const vertex = Math.floor(current / STATES_PER_VERTEX);
    const heading = Math.floor((current % STATES_PER_VERTEX) / CONTACT_STATES_PER_HEADING);
    const reached = current % CONTACT_STATES_PER_HEADING === 1;
    const finallyReached =
      reached ||
      !request.center ||
      (orthogonalContact([request.entry, request.end], request.center)?.distance ?? Infinity) <=
        request.radius + EPSILON;
    if (vertex === 1 && !opposite(heading, HEADING.right) && finallyReached) {
      const cost = distances.get(current)! + (heading === HEADING.right ? 0 : BEND_COST);
      if (cost < goalCost) {
        goal = current;
        goalCost = cost;
      }

      open.delete(current);
      closed.add(current);
      continue;
    }

    open.delete(current);
    closed.add(current);
    expandSearch(vertices, request, current, heading, reached, state);
  }

  return reconstructGuide(vertices[0], previous, goal);
}

function reconstructGuide(
  start: Point,
  previous: ReadonlyMap<number, { readonly state: number; readonly points: readonly Point[] }>,
  goal: number,
): readonly Point[] | undefined {
  if (goal < 0) {
    return undefined;
  }

  const points: Point[] = [];
  while (previous.has(goal)) {
    const step = previous.get(goal)!;
    points.unshift(...step.points.slice(1));
    goal = step.state;
  }

  return simplify([start, ...points]);
}

/** Invocation-owned costs, predecessor paths and cached visibility links for cardinal search. */
interface GuideSearchState {
  readonly distances: Map<number, number>;
  readonly previous: Map<number, { readonly state: number; readonly points: readonly Point[] }>;
  readonly open: Set<number>;
  readonly links: Map<string, readonly SearchLink[]>;
  readonly closed: Set<number>;
}

function searchKey(vertex: number, heading: number, reached: boolean): number {
  return vertex * STATES_PER_VERTEX + heading * CONTACT_STATES_PER_HEADING + Number(reached);
}

function nextSearchState(
  open: ReadonlySet<number>,
  distances: ReadonlyMap<number, number>,
  vertices: readonly Point[],
  entry: Point,
): { current: number; score: number } {
  let current = -1;
  let score = Infinity;
  for (const state of open) {
    const point = vertices[Math.floor(state / STATES_PER_VERTEX)];
    const estimate = distances.get(state)! + Math.abs(point.x - entry.x) + Math.abs(point.y - entry.y);
    if (current < 0 || estimate < score || (estimate === score && state < current)) {
      current = state;
      score = estimate;
    }
  }

  return { current, score };
}

function expandSearch(
  vertices: readonly Point[],
  request: OrthogonalGuideRequest,
  current: number,
  heading: number,
  reached: boolean,
  state: GuideSearchState,
): void {
  const { distances, previous, open, links, closed } = state;
  const vertex = Math.floor(current / STATES_PER_VERTEX);
  for (let next = 0; next < vertices.length; ++next) {
    if (next === vertex) {
      continue;
    }

    const linkKey = `${vertex}:${next}`;
    let candidates = links.get(linkKey);
    if (!candidates) {
      candidates = visibleLinks(vertices[vertex], vertices[next], request);
      links.set(linkKey, candidates);
    }

    for (const link of candidates) {
      if (opposite(heading, link.first)) {
        continue;
      }

      const state = searchKey(next, link.last, reached || link.contact);
      const cost = distances.get(current)! + link.cost + (heading === link.first ? 0 : BEND_COST);
      if (closed.has(state) || cost >= (distances.get(state) ?? Infinity)) {
        continue;
      }

      distances.set(state, cost);
      previous.set(state, { state: current, points: link.points });
      open.add(state);
    }
  }
}

function visibleLinks(start: Point, end: Point, request: OrthogonalGuideRequest): readonly SearchLink[] {
  const links: SearchLink[] = [];
  for (const input of [
    [start, { x: end.x, y: start.y }, end],
    [start, { x: start.x, y: end.y }, end],
  ]) {
    const points = simplify(input);
    const blocked = points.some((point, index) => {
      return index > 0 && request.obstacles.some((card) => hits(points[index - 1], point, card));
    });
    if (points.length < 2 || blocked) {
      continue;
    }

    links.push({
      points,
      first: direction(points[0], points[1]),
      last: direction(points[points.length - 2], points[points.length - 1]),
      cost: orthogonalPathCost(points),
      contact:
        !request.center ||
        (orthogonalContact(points, request.center)?.distance ?? Infinity) <= request.radius + EPSILON,
    });
  }

  return links;
}

function direction(start: Point, end: Point): number {
  if (start.y === end.y && start.x !== end.x) {
    return end.x > start.x ? HEADING.right : HEADING.left;
  }

  return start.x === end.x && start.y !== end.y ? (end.y > start.y ? HEADING.down : HEADING.up) : HEADING.invalid;
}

function opposite(first: number, second: number): boolean {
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

function simplify(input: readonly Point[]): Point[] {
  const points = input.filter(
    (point, index) => !index || point.x !== input[index - 1].x || point.y !== input[index - 1].y,
  );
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

function unique(input: readonly Point[]): Point[] {
  const seen = new Set<string>();
  return input.filter((point) => {
    const key = `${point.x}:${point.y}`;
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function inside(point: Point, card: GraphRect): boolean {
  return (
    point.x > card.left + EPSILON &&
    point.x < card.left + card.width - EPSILON &&
    point.y > card.top + EPSILON &&
    point.y < card.top + card.height - EPSILON
  );
}

function hits(start: Point, end: Point, card: GraphRect): boolean {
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

function rectangleDistance(card: GraphRect, start: Point, end: Point, center?: Point): number {
  const point = { x: card.left + card.width / 2, y: card.top + card.height / 2 };
  return (
    Math.hypot(start.x - point.x, start.y - point.y) +
    Math.hypot(end.x - point.x, end.y - point.y) +
    (center ? Math.hypot(center.x - point.x, center.y - point.y) : 0)
  );
}

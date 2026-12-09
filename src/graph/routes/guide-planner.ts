import {
  type OrthogonalGuideRequest,
  simplify,
  validOrthogonalGuide,
  orthogonalPathCost,
  EPSILON,
  BEND_COST,
  inside,
} from "./guide-geometry.js";
import type { Point } from "../../contracts/document.js";
import { search } from "./guide-search.js";
import { type GraphRect, ROUTE_AXIS } from "../geometry.js";

const DIRECT_ROUTE_BEND_ALLOWANCE = 2;

const SEARCH_OBSTACLE_LIMIT = 64;

const OUTER_DETOUR_MARGIN = 24;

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
  // Accept a simple route close to the shortest possible distance before searching the visibility graph.
  const minimum = Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
  if (best && bestCost <= minimum + BEND_COST * DIRECT_ROUTE_BEND_ALLOWANCE + EPSILON) {
    return best;
  }

  // Use visibility search when simpler candidates cannot meet the direct-route cost bound.
  const vertices = guideSearchVertices(request, nearest, contacts);
  const searched = search(vertices, request);
  if (searched) {
    // The visibility search scores travel and bends. Compare its result with the same lane penalty as other candidates.
    consider([start, ...searched, end]);
  }

  return best;
}

function guideAxes(request: OrthogonalGuideRequest, nearest: readonly GraphRect[]): { xs: Set<number>; ys: Set<number> } {
  const { exit, entry, center, radius } = request;
  // Candidate runs can follow port axes, skim card edges, or pass through the disk.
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
    // Each half can turn in either order. The combined route must still clear cards and avoid reversals.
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

function guideContacts(center: Point | undefined, radius: number, xs: ReadonlySet<number>, ys: ReadonlySet<number>): Point[] {
  const contacts = center ? [{ ...center }] : [];
  // For each axis through the disk, sample the chord midpoint and the two intersections with the rim.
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

  // Diagonal rim samples add choices when candidate axes only reach the disk at its extremes.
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

  // Keep the gates at indices zero and one for the search. Check every other point against all cards.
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
    // Measure how much of this segment lies inside the disk.
    const coverage = Math.max(0, Math.min(high, center[axis] + reach) - Math.max(low, center[axis] - reach));
    // Add a bonus for runs that extend past the center coordinate along their direction.
    const interior = Math.max(0, Math.min(center[axis] - low, high - center[axis], radius * 2));
    best = Math.max(best, coverage + interior);
  }

  return best;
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

function rectangleDistance(card: GraphRect, start: Point, end: Point, center?: Point): number {
  const point = { x: card.left + card.width / 2, y: card.top + card.height / 2 };
  return (
    Math.hypot(start.x - point.x, start.y - point.y) +
    Math.hypot(end.x - point.x, end.y - point.y) +
    (center ? Math.hypot(center.x - point.x, center.y - point.y) : 0)
  );
}

import type { Point } from "../../../contracts/index.js";
import type { Rect } from "./route-types.js";
import { clearLine, detourDistance, compareRects, inside, clearPath } from "./route-obstacles.js";
import { samePoint, euclidean, distance, uniquePoints, simplify } from "./route-geometry.js";
import { OUTER_DETOUR_MARGIN } from "./route-settings.js";

/** A visible orthogonal waypoint connection and its search cost. */
interface Link {
  readonly points: readonly Point[];
  readonly cost: number;
}

const SEARCH_OBSTACLES = 64;

const SEARCH_BEND_COST = 12;

/** Finds a corridor using sparse obstacle corners and bounds. */
export function searchRoute(start: Point, end: Point, cards: readonly Rect[], diagonal = false): readonly Point[] | undefined {
  if (diagonal && clearLine(start, end, cards)) {
    return [start, end];
  }

  const points = routeSearchPoints(start, end, cards);
  if (samePoint(start, end)) {
    return [start, end];
  }

  return findRoutePath(points, cards, diagonal);
}

function findRoutePath(points: readonly Point[], cards: readonly Rect[], diagonal: boolean) {
  const [start, end] = points;
  const goal = 1;
  const distances = new Array<number>(points.length).fill(Infinity);
  const previous = new Map<number, { readonly index: number; readonly link: Link }>();
  const open = new Set([0]);
  const closed = new Set<number>();
  distances[0] = 0;

  while (open.size) {
    const current = nearestSearchVertex(open, distances, points, end, diagonal);
    if (current === goal) {
      return reconstructSearchRoute(start, current, previous);
    }

    if (current < 0) {
      break;
    }

    open.delete(current);
    closed.add(current);

    for (let next = 0; next < points.length; ++next) {
      if (closed.has(next)) {
        continue;
      }

      // Use straight-line or Manhattan distance to skip visibility checks that cannot improve the path.
      const minimum =
        distances[current] + (diagonal ? euclidean(points[current], points[next]) : distance(points[current], points[next]));
      if (minimum >= distances[next]) {
        continue;
      }

      const link = visibleLink(points[current], points[next], cards, diagonal);
      if (!link || distances[current] + link.cost >= distances[next]) {
        continue;
      }

      distances[next] = distances[current] + link.cost;
      previous.set(next, { index: current, link });
      open.add(next);
    }
  }

  return undefined;
}

function routeSearchPoints(start: Point, end: Point, cards: readonly Rect[]): readonly Point[] {
  // Corners provide sparse detours; cap local obstacles instead of constructing a coordinate-product grid.
  const nearest = [...cards].sort(
    (left, right) => detourDistance(left, start, end) - detourDistance(right, start, end) || compareRects(left, right),
  );
  const active = nearest.slice(0, SEARCH_OBSTACLES);
  // Size the outside bypass from every card, even when only nearby corners become waypoints.
  const left = Math.min(start.x, end.x, ...cards.map((card) => card.left)) - OUTER_DETOUR_MARGIN;
  const right = Math.max(start.x, end.x, ...cards.map((card) => card.right)) + OUTER_DETOUR_MARGIN;
  const top = Math.min(start.y, end.y, ...cards.map((card) => card.top)) - OUTER_DETOUR_MARGIN;
  const bottom = Math.max(start.y, end.y, ...cards.map((card) => card.bottom)) + OUTER_DETOUR_MARGIN;
  return uniquePoints([
    start,
    end,
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
    ...active.flatMap((card) => [
      { x: card.left, y: card.top },
      { x: card.right, y: card.top },
      { x: card.left, y: card.bottom },
      { x: card.right, y: card.bottom },
    ]),
  ]).filter((point, index) => index < 2 || !cards.some((card) => inside(point, card)));
}

function nearestSearchVertex(
  open: ReadonlySet<number>,
  distances: readonly number[],
  points: readonly Point[],
  end: Point,
  diagonal: boolean,
): number {
  let current = -1;
  let score = Infinity;
  for (const index of open) {
    // Ignore future obstacles and bends to get a lower bound on the remaining travel.
    const estimate = distances[index] + (diagonal ? euclidean(points[index], end) : distance(points[index], end));
    if (estimate < score || (estimate === score && index < current)) {
      current = index;
      score = estimate;
    }
  }

  return current;
}

function reconstructSearchRoute(
  start: Point,
  current: number,
  previous: ReadonlyMap<number, { readonly index: number; readonly link: Link }>,
): readonly Point[] {
  const route: Point[] = [];
  while (previous.has(current)) {
    const step = previous.get(current)!;
    // Keep an elbow if the link has one, and let the preceding link supply the shared vertex.
    route.unshift(...step.link.points.slice(1));
    current = step.index;
  }

  route.unshift(start);
  return simplify(route);
}

function visibleLink(start: Point, end: Point, cards: readonly Rect[], diagonal = false): Link | undefined {
  if (diagonal) {
    return clearLine(start, end, cards) ? { points: [start, end], cost: euclidean(start, end) } : undefined;
  }

  const candidates = [simplify([start, { x: end.x, y: start.y }, end]), simplify([start, { x: start.x, y: end.y }, end])];
  for (const points of candidates) {
    if (clearPath(points, cards)) {
      return { points, cost: pathCost(points) };
    }
  }

  return undefined;
}

function pathCost(points: readonly Point[]): number {
  return points.reduce(
    (cost, point, index) => cost + (index ? distance(points[index - 1], point) : 0),
    Math.max(0, points.length - 2) * SEARCH_BEND_COST,
  );
}

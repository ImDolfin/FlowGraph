import {
  HEADING_COUNT,
  type OrthogonalGuideRequest,
  orthogonalContact,
  EPSILON,
  HEADING,
  opposite,
  BEND_COST,
  simplify,
  hits,
  direction,
  orthogonalPathCost,
} from "./guide-geometry.js";
import type { Point } from "../../contracts/document.js";

const CONTACT_STATES_PER_HEADING = 2;

const STATES_PER_VERTEX = HEADING_COUNT * CONTACT_STATES_PER_HEADING;

interface SearchLink {
  readonly points: readonly Point[];
  readonly first: number;
  readonly last: number;
  readonly cost: number;
  readonly contact: boolean;
}

/** Finds the lowest-cost visible path through the orthogonal guide vertices. */
export function search(vertices: readonly Point[], request: OrthogonalGuideRequest): readonly Point[] | undefined {
  const initiallyReached =
    !request.center ||
    (orthogonalContact([request.start, request.exit], request.center)?.distance ?? Infinity) <= request.radius + EPSILON;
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
      (orthogonalContact([request.entry, request.end], request.center)?.distance ?? Infinity) <= request.radius + EPSILON;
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
      contact: !request.center || (orthogonalContact(points, request.center)?.distance ?? Infinity) <= request.radius + EPSILON,
    });
  }

  return links;
}

import type { Point } from "../../contracts/document.js";
import { euclidean, towards, removeDuplicates } from "./route-geometry.js";
import { ROUTE_AXIS } from "../geometry.js";
import type { Rect } from "./route-types.js";
import { searchRoute } from "./corridor-search.js";
import { OUTER_DETOUR_MARGIN } from "./route-settings.js";
import { rectangle } from "./route-obstacles.js";

const SPLINE_RESERVATION_ID_PREFIX = "spline-reservation-";

const MINIMUM_SIMPLIFIABLE_KNOTS = 4;

const SPLINE_LANE_OFFSETS = [16, -16, 32, -32, 48, -48] as const;

const HORIZONTAL_GUIDE_DETOURS = [-48, 48] as const;

const SPLINE_SEGMENT_GUARDS = { minimumLength: 192, endpointOffset: 64 } as const;

const GUIDE_RESERVATION = { endpointGap: 32, padding: 12 } as const;

/** Builds candidate knot forms for an existing corridor. */
export function splineForms(knots: readonly Point[], waypoint: Point | undefined): readonly (readonly Point[])[] {
  if (waypoint || knots.length < MINIMUM_SIMPLIFIABLE_KNOTS) {
    return [knots];
  }

  // Endpoint tangents already enforce horizontal entry and exit. Try removing redundant rail knots.
  const first = knots[1].y === knots[0].y;
  const last = knots[knots.length - 2].y === knots[knots.length - 1].y;
  const forms: (readonly Point[])[] = [];
  if (first && last) {
    forms.push(knots.filter((_, index) => index !== 1 && index !== knots.length - 2));
  }

  if (first) {
    forms.push(knots.filter((_, index) => index !== 1));
  }

  if (last) {
    forms.push(knots.filter((_, index) => index !== knots.length - 2));
  }

  forms.push(knots);

  const guarded: Point[] = [knots[0]];
  for (let index = 1; index < knots.length; ++index) {
    const start = knots[index - 1];
    const end = knots[index];
    const length = euclidean(start, end);
    if (length > SPLINE_SEGMENT_GUARDS.minimumLength) {
      // Extra knots on long runs limit how far the surrounding turns can pull the spline off its corridor.
      const offset = SPLINE_SEGMENT_GUARDS.endpointOffset;
      guarded.push(towards(start, end, offset), towards(end, start, offset));
    }

    guarded.push(end);
  }

  if (guarded.length > knots.length) {
    forms.push(guarded);
  }

  return forms;
}

/** Offsets candidate spline lanes around occupied routes. */
export function splineLanes(
  knots: readonly Point[],
  waypoint: Point | undefined,
  occupied: boolean,
  laneKey = "",
): readonly (readonly Point[])[] {
  const candidates = [knots];
  if (waypoint || !occupied) {
    return candidates;
  }

  // Use the connection key to choose which side to try first consistently.
  const sign = [...laneKey].reduce((sum, character) => sum + character.codePointAt(0)!, 0) % 2 ? 1 : -1;
  const start = knots[0];
  const end = knots[knots.length - 1];
  for (const offset of SPLINE_LANE_OFFSETS) {
    const lane = sign * offset;
    if (knots.length === 2) {
      // Bend a direct curve by moving its midpoint along the unit normal to the endpoint chord.
      const length = euclidean(start, end) || 1;
      candidates.push([
        start,
        {
          x: start.x / 2 + end.x / 2 - ((end.y - start.y) / length) * lane,
          y: start.y / 2 + end.y / 2 + ((end.x - start.x) / length) * lane,
        },
        end,
      ]);
      continue;
    }

    for (const axis of [ROUTE_AXIS.x, ROUTE_AXIS.y]) {
      candidates.push(
        knots.map((point, index) => (!index || index === knots.length - 1 ? point : { ...point, [axis]: point[axis] + lane })),
      );
    }
  }

  return candidates;
}

/** Builds candidate corridors around obstacles and an optional guide. */
export function splineCorridors(
  start: Point,
  end: Point,
  exit: Point,
  entry: Point,
  cards: readonly Rect[],
  waypoint?: Point,
): readonly (readonly Point[])[] {
  if (!waypoint) {
    const middle = searchRoute(exit, entry, cards, true);
    const candidates = middle ? [removeDuplicates([start, ...middle, end])] : [];
    for (const y of [
      Math.min(start.y, end.y, ...cards.map((card) => card.top)) - OUTER_DETOUR_MARGIN,
      Math.max(start.y, end.y, ...cards.map((card) => card.bottom)) + OUTER_DETOUR_MARGIN,
    ]) {
      candidates.push(removeDuplicates([start, exit, { x: exit.x, y }, { x: entry.x, y }, entry, end]));
    }

    return candidates;
  }

  const first = searchRoute(exit, waypoint, cards, true);
  const second = searchRoute(waypoint, entry, cards, true);
  if (!first || !second) {
    return [];
  }

  const candidates = [removeDuplicates([start, ...first, ...second.slice(1), end])];
  // Try routing each half around the other to avoid retracing near the waypoint.
  const alternateSecond = searchRoute(waypoint, entry, [...cards, ...corridorReservations(first, true)], true);
  if (alternateSecond) {
    candidates.push(removeDuplicates([start, ...first, ...alternateSecond.slice(1), end]));
  }

  const alternateFirst = searchRoute(exit, waypoint, [...cards, ...corridorReservations(second, false)], true);
  if (alternateFirst) {
    candidates.push(removeDuplicates([start, ...alternateFirst, ...second.slice(1), end]));
  }

  return [...candidates, ...horizontalGuideDetours(start, end, exit, entry, waypoint, first, second)];
}

function horizontalGuideDetours(
  start: Point,
  end: Point,
  exit: Point,
  entry: Point,
  waypoint: Point,
  first: readonly Point[],
  second: readonly Point[],
): readonly (readonly Point[])[] {
  const candidates: (readonly Point[])[] = [];
  if (start.y === waypoint.y && end.y === waypoint.y) {
    // A guide beyond either port would make a direct pair of routes double back along the same line.
    for (const offset of HORIZONTAL_GUIDE_DETOURS) {
      if (waypoint.x >= end.x) {
        candidates.push(
          removeDuplicates([
            start,
            ...first,
            { x: waypoint.x, y: waypoint.y + offset },
            { x: entry.x, y: waypoint.y + offset },
            entry,
            end,
          ]),
        );
      }

      if (waypoint.x <= start.x) {
        candidates.push(
          removeDuplicates([
            start,
            exit,
            { x: exit.x, y: waypoint.y + offset },
            { x: waypoint.x, y: waypoint.y + offset },
            waypoint,
            ...second.slice(1),
            end,
          ]),
        );
      }
    }
  }

  return candidates;
}

function corridorReservations(points: readonly Point[], guideAtEnd: boolean): readonly Rect[] {
  const { endpointGap, padding } = GUIDE_RESERVATION;
  const reservations: Rect[] = [];
  for (let index = 1; index < points.length; ++index) {
    let start = points[index - 1];
    let end = points[index];
    // Leave space around the shared guide so the other half can reach it.
    if (guideAtEnd && index === points.length - 1) {
      if (euclidean(start, end) <= endpointGap) {
        continue;
      }

      end = towards(end, start, endpointGap);
    } else if (!guideAtEnd && index === 1) {
      if (euclidean(start, end) <= endpointGap) {
        continue;
      }

      start = towards(start, end, endpointGap);
    }

    reservations.push(
      rectangle({
        id: `${SPLINE_RESERVATION_ID_PREFIX}${index}`,
        left: Math.min(start.x, end.x) - padding,
        top: Math.min(start.y, end.y) - padding,
        width: Math.abs(end.x - start.x) + padding * 2,
        height: Math.abs(end.y - start.y) + padding * 2,
      }),
    );
  }

  return reservations;
}

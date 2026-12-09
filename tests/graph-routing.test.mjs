import assert from "node:assert/strict";
import test from "node:test";
import { routeConnection, translateRoutedConnection } from "../dist/workbench/graph/routing.js";
import { fitGraphText } from "../dist/workbench/graph/presentation.js";
import { planOrthogonalGuide } from "../dist/workbench/graph/orthogonal-guide.js";

const EPSILON = 1e-6;
const card = (id, left, top, width = 144, height = 100) => ({ id, left, top, width, height });
const output = obstacle => ({ x: obstacle.left + obstacle.width - 5.84, y: obstacle.top + obstacle.height / 2 });
const input = obstacle => ({ x: obstacle.left + 5.84, y: obstacle.top + obstacle.height / 2 });

/** Samples rendered SVG geometry, including the actual cubic curves used by the editor. */
function renderedGeometry(path) {
  const tokens = path.match(/[MLQC]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi);
  const samples = [];
  const lines = [];
  let position = { x: 0, y: 0 };
  let index = 0;

  while (index < tokens.length) {
    const command = tokens[index++];
    const next = { x: Number(tokens[index++]), y: Number(tokens[index++]) };
    if (command === "M") {
      position = next;
      samples.push(position);
      continue;
    }
    if (command === "L") {
      lines.push([position, next]);
      const count = Math.max(1, Math.ceil(Math.hypot(next.x - position.x, next.y - position.y) / 3));
      for (let step = 1; step <= count; ++step) {
        const amount = step / count;
        samples.push(step === count ? { ...next } : { x: position.x + (next.x - position.x) * amount, y: position.y + (next.y - position.y) * amount });
      }
      position = next;
      continue;
    }
    assert.ok(command === "Q" || command === "C");
    const second = { x: Number(tokens[index++]), y: Number(tokens[index++]) };
    const end = command === "C" ? { x: Number(tokens[index++]), y: Number(tokens[index++]) } : second;
    const count = 256;
    for (let step = 1; step <= count; ++step) {
      const amount = step / count;
      const previous = 1 - amount;
      samples.push(step === count ? { ...end } : command === "C" ? {
        x: previous ** 3 * position.x + 3 * previous ** 2 * amount * next.x + 3 * previous * amount ** 2 * second.x + amount ** 3 * end.x,
        y: previous ** 3 * position.y + 3 * previous ** 2 * amount * next.y + 3 * previous * amount ** 2 * second.y + amount ** 3 * end.y
      } : {
        x: previous * previous * position.x + 2 * previous * amount * next.x + amount * amount * end.x,
        y: previous * previous * position.y + 2 * previous * amount * next.y + amount * amount * end.y
      });
    }
    position = end;
  }
  return { samples, lines };
}

/** Distinguishes actual card interiors from their boundaries and the two permitted endpoint portals. */
function inCard(point, obstacle) {
  return point.x > obstacle.left + EPSILON && point.x < obstacle.left + obstacle.width - EPSILON
    && point.y > obstacle.top + EPSILON && point.y < obstacle.top + obstacle.height - EPSILON;
}

/** Measures actual rendered samples, excluding neither curves nor endpoint stems. */
function maximumDisplacement(before, after) {
  assert.equal(after.length, before.length, "retained curve sampling stays comparable");
  return Math.max(...before.map((point, index) => Math.hypot(point.x - after[index].x, point.y - after[index].y)));
}

/** Measures visible tangent discontinuities between adjacent cubic sections. */
function maximumJoinAngle(route) {
  let maximum = 0;
  for (let index = 1; index < route.curves.length; ++index) {
    const before = route.curves[index - 1];
    const after = route.curves[index];
    const incoming = { x: before.end.x - before.control2.x, y: before.end.y - before.control2.y };
    const outgoing = { x: after.control1.x - after.start.x, y: after.control1.y - after.start.y };
    const length = Math.hypot(incoming.x, incoming.y) * Math.hypot(outgoing.x, outgoing.y);
    assert.ok(length > 0, "smooth sections retain a defined tangent at their join");
    const cosine = Math.max(-1, Math.min(1, (incoming.x * outgoing.x + incoming.y * outgoing.y) / length));
    maximum = Math.max(maximum, Math.acos(cosine) * 180 / Math.PI);
  }
  return maximum;
}

/** Counts significant horizontal direction changes independently of SVG command count. */
function horizontalTurns(route) {
  const samples = renderedGeometry(route.path).samples;
  let direction = 0;
  let turns = 0;
  for (let index = 1; index < samples.length; ++index) {
    const delta = samples[index].x - samples[index - 1].x;
    if (Math.abs(delta) <= EPSILON) {
      continue;
    }
    const next = Math.sign(delta);
    if (direction && next !== direction) {
      ++turns;
    }
    direction = next;
  }
  return turns;
}

/** Evaluates signed geometric curvature independently of the spline's knot parameterization. */
function curvature(curve, amount) {
  const remaining = 1 - amount;
  const dx = 3 * remaining ** 2 * (curve.control1.x - curve.start.x) + 6 * remaining * amount * (curve.control2.x - curve.control1.x) + 3 * amount ** 2 * (curve.end.x - curve.control2.x);
  const dy = 3 * remaining ** 2 * (curve.control1.y - curve.start.y) + 6 * remaining * amount * (curve.control2.y - curve.control1.y) + 3 * amount ** 2 * (curve.end.y - curve.control2.y);
  const ddx = 6 * remaining * (curve.control2.x - 2 * curve.control1.x + curve.start.x) + 6 * amount * (curve.end.x - 2 * curve.control2.x + curve.control1.x);
  const ddy = 6 * remaining * (curve.control2.y - 2 * curve.control1.y + curve.start.y) + 6 * amount * (curve.end.y - 2 * curve.control2.y + curve.control1.y);
  assert.ok(Math.hypot(dx, dy) > EPSILON, "the spline has a defined direction at its guide knots");
  return (dx * ddy - dy * ddx) / Math.hypot(dx, dy) ** 3;
}

/** Checks shared direction and curvature at every interpolation knot. */
function assertContinuousSpline(route) {
  assert.ok(maximumJoinAngle(route) < .001);
  for (let index = 1; index < route.curves.length; ++index) {
    assert.ok(Math.abs(curvature(route.curves[index - 1], 1) - curvature(route.curves[index], 0)) < 1e-8, "the whole spline keeps continuous geometric curvature");
  }
}

/** Finds the actual spline direction where it passes through the saved nodule point. */
function guideDirection(route) {
  const curve = route.curves[route.marker.curve];
  const tangent = route.marker.t === 0
    ? { x: curve.control1.x - curve.start.x, y: curve.control1.y - curve.start.y }
    : { x: curve.end.x - curve.control2.x, y: curve.end.y - curve.control2.y };
  const length = Math.hypot(tangent.x, tangent.y);
  return { x: tangent.x / length, y: tangent.y / length };
}

/** Detects proper crossings of the independently sampled rendered line, excluding shared endpoints. */
function hasProperCrossing(samples) {
  const cross = (a, b, point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  const opposite = (one, two) => one > 1e-8 && two < -1e-8 || one < -1e-8 && two > 1e-8;
  for (let first = 1; first < samples.length; ++first) {
    const a = samples[first - 1];
    const b = samples[first];
    for (let second = first + 2; second < samples.length; ++second) {
      const c = samples[second - 1];
      const d = samples[second];
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.min(a.x, b.x) > Math.max(c.x, d.x)
        || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.min(a.y, b.y) > Math.max(c.y, d.y)) {
        continue;
      }
      if (opposite(cross(a, b, c), cross(a, b, d)) && opposite(cross(c, d, a), cross(c, d, b))) {
        return true;
      }
    }
  }
  return false;
}

/** Measures the visible cardinal path rather than guide or SVG command counts. */
function orthogonalMetrics(route) {
  const lines = renderedGeometry(route.path).lines.filter(([from, to]) => from.x !== to.x || from.y !== to.y);
  let bends = 0;
  let length = 0;
  let previous;
  for (const [from, to] of lines) {
    const heading = from.x === to.x ? to.y > from.y ? "down" : "up" : to.x > from.x ? "right" : "left";
    if (previous && heading !== previous) {
      ++bends;
    }
    previous = heading;
    length += Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
  }
  return { bends, length };
}

/** Checks the rendered style geometrically, including straight cubics disguised as curves. */
function assertStyle(route, style) {
  const { samples, lines } = renderedGeometry(route.path);
  if (style === "orthogonal") {
    assert.doesNotMatch(route.path, /[CQ]/);
    assert.ok(lines.every(([from, to]) => from.x === to.x || from.y === to.y), "orthogonal lines stay on one world axis");
    for (let index = 1; index < lines.length; ++index) {
      const [from, knot] = lines[index - 1];
      const [, to] = lines[index];
      const incoming = { x: knot.x - from.x, y: knot.y - from.y };
      const outgoing = { x: to.x - knot.x, y: to.y - knot.y };
      assert.ok(incoming.x * outgoing.x + incoming.y * outgoing.y >= 0, "orthogonal corners do not immediately reverse along the same line");
    }
    return;
  }
  const axis = samples.every(point => Math.abs(point.y - samples[0].y) < EPSILON)
    || samples.every(point => Math.abs(point.x - samples[0].x) < EPSILON);
  if (axis) {
    return;
  }
  assert.doesNotMatch(route.path, /[LQ]/, "a curved connection has no separate straight stems or body lines");
  for (const curve of route.curves) {
    const dx = curve.end.x - curve.start.x;
    const dy = curve.end.y - curve.start.y;
    const first = Math.abs(dx * (curve.control1.y - curve.start.y) - dy * (curve.control1.x - curve.start.x));
    const second = Math.abs(dx * (curve.control2.y - curve.start.y) - dy * (curve.control2.x - curve.start.x));
    assert.ok(Math.max(first, second) > Math.max(1, Math.hypot(dx, dy)) * 1e-6, "each cubic section has actual curvature");
  }
  assert.ok(maximumJoinAngle(route) < 4, "curved joins retain one continuous tangent");
}

/** Verifies geometric behavior independently of the router's candidate/search strategy. */
function assertClearRoute(route, start, end, obstacles, sourceId, targetId) {
  assert.equal(route.obstructed, false);
  assert.deepEqual(route.points[0], start);
  assert.deepEqual(route.points.at(-1), end);
  assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
  assert.ok(Number.isFinite(route.captionMaxWidth));

  const { samples, lines } = renderedGeometry(route.path);
  assert.deepEqual(samples[0], start);
  assert.deepEqual(samples.at(-1), end);
  const exits = new Map(obstacles.map(obstacle => [obstacle.id, samples.findIndex(point => !inCard(point, obstacle))]));
  const entries = new Map(obstacles.map(obstacle => {
    let index = samples.length - 1;
    while (index >= 0 && inCard(samples[index], obstacle)) {
      --index;
    }
    return [obstacle.id, index + 1];
  }));
  for (const [index, point] of samples.entries()) {
    assert.ok(point.x >= route.bounds.left - EPSILON && point.x <= route.bounds.left + route.bounds.width + EPSILON);
    assert.ok(point.y >= route.bounds.top - EPSILON && point.y <= route.bounds.top + route.bounds.height + EPSILON);
    for (const obstacle of obstacles) {
      if (!inCard(point, obstacle)) {
        continue;
      }
      const sourcePortal = obstacle.id === sourceId && index < exits.get(obstacle.id)
        && point.x >= start.x - EPSILON && point.x <= obstacle.left + obstacle.width + EPSILON;
      const targetPortal = obstacle.id === targetId && index >= entries.get(obstacle.id)
        && point.x >= obstacle.left - EPSILON && point.x <= end.x + EPSILON;
      assert.ok(sourcePortal || targetPortal, `rendered path penetrates ${obstacle.id} at ${point.x}, ${point.y}`);
    }
  }

  const onLine = lines.some(([from, to]) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const distance = Math.abs((to.x - from.x) * (route.midpoint.y - from.y) - (to.y - from.y) * (route.midpoint.x - from.x)) / (length || 1);
    return distance < EPSILON && route.midpoint.x >= Math.min(from.x, to.x) - EPSILON && route.midpoint.x <= Math.max(from.x, to.x) + EPSILON
      && route.midpoint.y >= Math.min(from.y, to.y) - EPSILON && route.midpoint.y <= Math.max(from.y, to.y) + EPSILON;
  });
  const diskContact = route.style === "orthogonal" && route.waypointRadius > 0 && lines.some(([from, to]) => {
    const closest = { x: Math.max(Math.min(from.x, to.x), Math.min(route.midpoint.x, Math.max(from.x, to.x))), y: Math.max(Math.min(from.y, to.y), Math.min(route.midpoint.y, Math.max(from.y, to.y))) };
    return Math.hypot(closest.x - route.midpoint.x, closest.y - route.midpoint.y) <= route.waypointRadius + EPSILON;
  });
  assert.ok(onLine || diskContact || samples.some(point => Math.hypot(point.x - route.midpoint.x, point.y - route.midpoint.y) < .02), "the rendered line meets the marker center or its orthogonal steering disk");
  for (const obstacle of obstacles) {
    assert.equal(inCard(route.midpoint, obstacle), false, "marker stays outside cards");
  }
  if (route.captionMaxWidth > 0) {
    const half = route.captionMaxWidth / 2;
    for (const obstacle of obstacles) {
      const overlapsX = route.midpoint.x + half > obstacle.left && route.midpoint.x - half < obstacle.left + obstacle.width;
      const overlapsY = route.midpoint.y - 8 > obstacle.top && route.midpoint.y - 24 < obstacle.top + obstacle.height;
      assert.equal(overlapsX && overlapsY, false, "caption space does not cover a card");
    }
  }
}

test("forward connections retain exact inset anchors and a safe horizontal marker/caption", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 80);
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, [source, target], source.id, target.id);

  assertClearRoute(route, start, end, [source, target], source.id, target.id);
  assert.ok(route.captionMaxWidth > 100);
});

test("orthogonal and fully curved styles preserve exact ports while taking different card-clear paths", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 160);
  const blocker = card("middle", 260, 40, 140, 200);
  const obstacles = [source, blocker, target];
  const start = output(source);
  const end = input(target);

  for (const style of ["orthogonal", "curved"]) {
    const route = routeConnection(start, end, obstacles, source.id, target.id, { style });
    assertClearRoute(route, start, end, obstacles, source.id, target.id);
    assertStyle(route, style);
    assert.equal(route.style, style);
  }
  const automatic = routeConnection(start, end, obstacles, source.id, target.id);
  assertStyle(automatic, "curved");
});

test("curved forward, vertical and return links contain no straight body or rail sections", () => {
  const scenarios = [
    [card("source", 0, 80), card("target", 500, 140)],
    [card("source", 0, 80), card("target", 0, 360)],
    [card("source", 500, 80), card("target", 0, 80)],
    [card("same", 0, 80)]
  ];
  for (const obstacles of scenarios) {
    const source = obstacles[0];
    const target = obstacles.at(-1);
    const route = routeConnection(output(source), input(target), obstacles, source.id, target.id, { style: "curved" });
    assertClearRoute(route, output(source), input(target), obstacles, source.id, target.id);
    assertStyle(route, "curved");
    assert.deepEqual(route.curves[0].start, output(source));
    assert.deepEqual(route.curves.at(-1).end, input(target));
    assert.equal(route.curves[0].control1.y, output(source).y);
    assert.equal(route.curves.at(-1).control2.y, input(target).y);
  }
});

test("automatic and manually guided curved links share a globally continuous spline", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 160);
  const blocker = card("middle", 260, 40, 140, 200);
  const obstacles = [source, blocker, target];
  const start = output(source);
  const end = input(target);
  const automatic = routeConnection(start, end, obstacles, source.id, target.id);
  assertClearRoute(automatic, start, end, obstacles, source.id, target.id);
  assertStyle(automatic, "curved");
  assertContinuousSpline(automatic);
  assert.equal(automatic.waypoint, undefined);
  assert.equal(automatic.waypointRadius, undefined);
  assert.equal(automatic.attachment, undefined);

  const guided = routeConnection(start, end, obstacles, source.id, target.id, {
    waypoint: automatic.midpoint,
  });
  assertClearRoute(guided, start, end, obstacles, source.id, target.id);
  assertStyle(guided, "curved");
  assertContinuousSpline(guided);
  assert.deepEqual(guided.midpoint, automatic.midpoint);
});

test("near-vertical automatic curves stay compact and continuous through zero horizontal separation", () => {
  const start = { x: 0, y: 0 };
  const forwardEnd = { x: 10, y: 300 };
  let previous = routeConnection(start, forwardEnd, [], "source");
  assertClearRoute(previous, start, forwardEnd, [], "source");
  const forward = renderedGeometry(previous.path).samples;
  assert.ok(
    forward.slice(1).every((point, index) => point.x >= forward[index].x - EPSILON),
    "a clear forward curve cannot reverse horizontally near its ports",
  );

  for (let x = 9.75; x >= -10; x -= 0.25) {
    const end = { x, y: 300 };
    const next = routeConnection(start, end, [], "source", undefined, { previous });
    assertClearRoute(next, start, end, [], "source");
    assertStyle(next, "curved");
    assert.ok(
      maximumDisplacement(renderedGeometry(previous.path).samples, renderedGeometry(next.path).samples) <= 0.3,
      "crossing the vertical alignment cannot abruptly grow terminal handles",
    );
    previous = next;
  }
});

test("an unobstructed aligned connection may remain wholly straight", () => {
  const source = card("source", 0, 80);
  const target = card("target", 500, 80);
  const route = routeConnection(output(source), input(target), [source, target], source.id, target.id, { style: "curved" });
  assertClearRoute(route, output(source), input(target), [source, target], source.id, target.id);
  assert.ok(renderedGeometry(route.path).samples.every(point => point.y === output(source).y));
});

test("manual nodules lie exactly on both styles and steer routes around cards", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 160);
  const blocker = card("middle", 260, 40, 140, 200);
  const obstacles = [source, blocker, target];
  const waypoint = { x: 340, y: -60 };

  for (const style of ["orthogonal", "curved"]) {
    const route = routeConnection(output(source), input(target), obstacles, source.id, target.id, { style, waypoint });
    assertClearRoute(route, output(source), input(target), obstacles, source.id, target.id);
    assertStyle(route, style);
    assert.deepEqual(route.midpoint, waypoint);
    assert.deepEqual(route.waypoint, waypoint);
  }
});

test("orthogonal guides admit every cardinal flow without synthetic horizontal middle ports", () => {
  for (const [start, end, waypoint, expected] of [
    [{ x: 0, y: 0 }, { x: 600, y: 400 }, { x: 300, y: 200 }, "down"],
    [{ x: 0, y: 400 }, { x: 600, y: 0 }, { x: 300, y: 200 }, "up"],
    [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 300, y: 0 }, "right"],
    [{ x: 600, y: 0 }, { x: 0, y: 400 }, { x: 300, y: 200 }, "left"]
  ]) {
    const route = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: 8 });
    assertClearRoute(route, start, end, [], "source");
    assertStyle(route, "orthogonal");
    assert.deepEqual(route.midpoint, waypoint);
    const contact = renderedGeometry(route.path).lines.find(([from, to]) => route.attachment.x >= Math.min(from.x, to.x) - EPSILON && route.attachment.x <= Math.max(from.x, to.x) + EPSILON
      && route.attachment.y >= Math.min(from.y, to.y) - EPSILON && route.attachment.y <= Math.max(from.y, to.y) + EPSILON);
    const [from, to] = contact;
    const heading = from.x === to.x ? to.y > from.y ? "down" : "up" : to.x > from.x ? "right" : "left";
    assert.equal(heading, expected);
    if (expected === "down" || expected === "up") {
      assert.deepEqual(orthogonalMetrics(route), { bends: 2, length: 1000 }, "an interior vertical guide needs only the two real endpoint turns");
    }
  }
});

test("a straight corridor can cross an off-center disk chord without any guide dogleg", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 400, y: 0 };
  const waypoint = { x: 200, y: 6 };
  const route = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: 10 });
  assertClearRoute(route, start, end, [], "source");
  assertStyle(route, "orthogonal");
  assert.deepEqual(orthogonalMetrics(route), { bends: 0, length: 400 });
  assert.deepEqual(route.midpoint, waypoint);
  assert.deepEqual(route.attachment, { x: 200, y: 0 });
  assert.ok(route.points.every(point => point.y === 0));
});

test("diagonal rim contact minimizes Manhattan length beyond cardinal circle ports", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 100, y: 0 };
  const waypoint = { x: 200, y: 100 };
  const centered = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint });
  const radius = 10;
  const route = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: radius });
  assertClearRoute(route, start, end, [], "source");
  assertStyle(route, "orthogonal");
  assert.equal(orthogonalMetrics(route).bends, orthogonalMetrics(centered).bends);
  assert.ok(Math.abs(orthogonalMetrics(centered).length - orthogonalMetrics(route).length - 2 * radius * Math.SQRT2) < EPSILON);
  assert.ok(Math.abs(route.attachment.x - waypoint.x + radius / Math.SQRT2) < EPSILON);
  assert.ok(Math.abs(route.attachment.y - waypoint.y + radius / Math.SQRT2) < EPSILON);
});

test("an already reached disk does not hide a better two-bend track beyond the disk", () => {
  const points = planOrthogonalGuide({
    start: { x: 0, y: 0 }, end: { x: 100, y: 100 }, exit: { x: 10, y: 0 }, entry: { x: 90, y: 100 },
    center: { x: 20, y: 0 }, radius: 5,
    obstacles: [{ left: 0, top: 20, width: 30, height: 60 }, { left: 80, top: 0, width: 15, height: 3 }]
  });
  assert.ok(points);
  const path = `M ${points[0].x} ${points[0].y}` + points.slice(1).map(point => ` L ${point.x} ${point.y}`).join("");
  assert.deepEqual(orthogonalMetrics({ path }), { bends: 2, length: 200 });
});

test("radius changes invalidate retained contact while translation preserves the steering disk", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 400, y: 0 };
  const waypoint = { x: 200, y: 8.25 };
  const previous = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: 8.5 });
  assert.deepEqual(orthogonalMetrics(previous), { bends: 0, length: 400 });
  for (const radius of [8, 0]) {
    const route = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: radius, previous });
    assertClearRoute(route, start, end, [], "source");
    assert.ok(Math.hypot(route.attachment.x - waypoint.x, route.attachment.y - waypoint.y) <= radius + EPSILON);
    assert.notEqual(route.path, previous.path);
  }
  const delta = { x: 37.25, y: -14.5 };
  const translated = translateRoutedConnection(previous, delta);
  assert.equal(translated.waypointRadius, 8.5);
  assert.deepEqual(translated.midpoint, { x: waypoint.x + delta.x, y: waypoint.y + delta.y });
  assert.deepEqual(translated.attachment, { x: previous.attachment.x + delta.x, y: previous.attachment.y + delta.y });
});

test("orthogonal circle motion keeps and continuously slides a contacted run", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 600, y: 400 };
  const radius = 8;
  let previous = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint: { x: 300, y: 200 }, waypointRadius: radius });
  for (let step = 1; step <= 40; ++step) {
    const waypoint = { x: 300 + step * .5, y: 200 };
    const next = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: radius, previous });
    assertClearRoute(next, start, end, [], "source");
    assertStyle(next, "orthogonal");
    assert.equal(orthogonalMetrics(next).bends, 2);
    assert.ok(Math.abs(next.attachment.x - previous.attachment.x) <= .5 + EPSILON, "the contacted vertical run slides by at most the guide step");
    previous = next;
  }
});

test("an inward-moving orthogonal guide continuously shortens its original contacted run", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 100, y: 0 };
  const radius = 8;
  const original = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint: { x: 50, y: 100 }, waypointRadius: radius });
  let previous = original;
  for (let height = 99.5; height >= 20; height -= .5) {
    const waypoint = { x: 50, y: height };
    const next = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint, waypointRadius: radius, previous });
    assertClearRoute(next, start, end, [], "source");
    assertStyle(next, "orthogonal");
    assert.deepEqual(orthogonalMetrics(next), { bends: 4, length: 100 + 2 * (height - radius) }, "the route keeps the shortest outward excursion as the guide moves inward");
    assert.equal(next.points.length, previous.points.length);
    assert.ok(next.points.every((point, index) => Math.hypot(point.x - previous.points[index].x, point.y - previous.points[index].y) <= .5 + EPSILON));
    previous = next;
  }
  const moved = routeConnection(start, end, [], "source", undefined, { style: "orthogonal", waypoint: { x: 50, y: 20 }, waypointRadius: radius, previous: original });
  assert.deepEqual(orthogonalMetrics(moved), { bends: 4, length: 124 }, "a large guide move cannot leave the old distant horizontal detour behind");
});

test("orthogonal routes use the efficient planner before the first manual guide edit", () => {
  const source = card("source", 100, 100);
  const target = card("target", 100, 400);
  const start = output(source);
  const end = input(target);
  const obstacles = [source, target];
  const automatic = routeConnection(start, end, obstacles, source.id, target.id, {
    style: "orthogonal"
  });
  assertClearRoute(automatic, start, end, obstacles, source.id, target.id);
  assertStyle(automatic, "orthogonal");
  assert.equal(orthogonalMetrics(automatic).bends, 4);
  assert.ok(automatic.points.every(point => point.y >= start.y && point.y <= end.y));
  assert.equal(automatic.waypoint, undefined);
  assert.equal(automatic.waypointRadius, undefined);
  assert.equal(automatic.attachment, undefined);

  const guided = routeConnection(start, end, obstacles, source.id, target.id, {
    style: "orthogonal", waypoint: automatic.midpoint, waypointRadius: 8.5
  });
  assert.deepEqual(orthogonalMetrics(guided), orthogonalMetrics(automatic));
});

test("returning an orthogonal guide restores the efficient route in either endpoint order", () => {
  for (const [start, end, initial, outside] of [
    [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: -20, y: 50 }, { x: -100, y: 50 }],
    [{ x: 300, y: 0 }, { x: 0, y: 100 }, { x: 180, y: 50 }, { x: -100, y: 50 }]
  ]) {
    const first = routeConnection(start, end, [], "source", undefined, {
      style: "orthogonal", waypoint: initial
    });
    const expanded = routeConnection(start, end, [], "source", undefined, {
      style: "orthogonal", waypoint: outside, previous: first
    });
    const returned = routeConnection(start, end, [], "source", undefined, {
      style: "orthogonal", waypoint: initial, previous: expanded
    });
    assertClearRoute(returned, start, end, [], "source");
    assertStyle(returned, "orthogonal");
    assert.deepEqual(returned.midpoint, initial);
    assert.deepEqual(orthogonalMetrics(returned), orthogonalMetrics(first));
    assert.deepEqual(returned.points, first.points);
  }
});

test("a slow outward and return drag removes extra length without a geometry jump", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 100, y: 100 };
  const initial = { x: -20, y: 50 };
  let previous = routeConnection(start, end, [], "source", undefined, {
    style: "orthogonal", waypoint: initial
  });
  const initialMetrics = orthogonalMetrics(previous);
  const positions = [
    ...Array.from({ length: 160 }, (_, index) => -20 - (index + 1) / 2),
    ...Array.from({ length: 160 }, (_, index) => -100 + (index + 1) / 2)
  ];
  for (const x of positions) {
    const waypoint = { x, y: initial.y };
    const next = routeConnection(start, end, [], "source", undefined, {
      style: "orthogonal", waypoint, previous
    });
    assertClearRoute(next, start, end, [], "source");
    assertStyle(next, "orthogonal");
    assert.deepEqual(next.midpoint, waypoint);
    assert.equal(orthogonalMetrics(next).length, initialMetrics.length + 2 * (initial.x - x));
    assert.equal(next.points.length, previous.points.length);
    assert.ok(next.points.every((point, index) => {
      return Math.hypot(point.x - previous.points[index].x, point.y - previous.points[index].y) <= .5 + EPSILON;
    }));
    previous = next;
  }
  assert.deepEqual(orthogonalMetrics(previous), initialMetrics);
});

test("curved guides ignore a positive disk radius and remain center constrained", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 400, y: 100 };
  const waypoint = { x: 200, y: -80 };
  const exact = routeConnection(start, end, [], "source", undefined, { waypoint });
  const radius = routeConnection(start, end, [], "source", undefined, { waypoint, waypointRadius: 8.5 });
  assert.equal(radius.path, exact.path);
  assert.deepEqual(radius.midpoint, waypoint);
});

test("invalid steering radii are rejected before geometry planning", () => {
  for (const waypointRadius of [-1, NaN, Infinity]) {
    assert.throws(() => routeConnection({ x: 0, y: 0 }, { x: 100, y: 0 }, [], "source", undefined, { waypointRadius }), TypeError);
  }
});

test("manual waypoint motion retains smooth exact placement through fractional steps and reset", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 220);
  const obstacles = [source, target];
  const initial = { x: 350, y: 30 };
  let previous = routeConnection(output(source), input(target), obstacles, source.id, target.id, { waypoint: initial });
  for (let step = 1; step <= 20; ++step) {
    const waypoint = { x: initial.x + step * .5, y: initial.y + step * .2 };
    const next = routeConnection(output(source), input(target), obstacles, source.id, target.id, { waypoint, previous });
    assertClearRoute(next, output(source), input(target), obstacles, source.id, target.id);
    assertStyle(next, "curved");
    assert.deepEqual(next.midpoint, waypoint);
    assert.ok(maximumDisplacement(renderedGeometry(previous.path).samples, renderedGeometry(next.path).samples) <= 1);
    previous = next;
  }
  const reset = routeConnection(output(source), input(target), obstacles, source.id, target.id, { previous });
  const fresh = routeConnection(output(source), input(target), obstacles, source.id, target.id);
  assert.equal(reset.path, fresh.path, "automatic reset does not retain the old manual detour");
  assert.equal(reset.waypoint, undefined);
});

test("a manually guided arch is one spline with one vertical turn and no extra side lobes", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 400, y: 0 };
  const waypoint = { x: 200, y: -100 };
  const route = routeConnection(start, end, [], "source", undefined, { waypoint });
  assertClearRoute(route, start, end, [], "source");
  assertStyle(route, "curved");
  assertContinuousSpline(route);
  assert.equal(route.curves.length, 2);
  assert.equal(horizontalTurns(route), 0);
  const samples = renderedGeometry(route.path).samples;
  const guide = samples.findIndex(point => point.x === waypoint.x && point.y === waypoint.y);
  assert.ok(samples.slice(1, guide + 1).every((point, index) => point.y <= samples[index].y + EPSILON));
  assert.ok(samples.slice(guide + 1).every((point, index) => point.y >= samples[guide + index].y - EPSILON));
});

test("a tall symmetric arch keeps a regular direction through its guide instead of a zero-speed cusp", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 500, y: 0 };
  const waypoint = { x: 250, y: Math.sqrt(500000) };
  const route = routeConnection(start, end, [], "source", undefined, { waypoint });
  assertClearRoute(route, start, end, [], "source");
  assertStyle(route, "curved");
  assertContinuousSpline(route);
  const direction = guideDirection(route);
  assert.ok(direction.x > .99 && Math.abs(direction.y) < .001, "the arch flows continuously across its regular apex");
  assert.equal(horizontalTurns(route), 0);
});

test("slow tall-arch guide movement does not switch terminal handles near a former cusp threshold", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 500, y: 0 };
  let previous = routeConnection(start, end, [], "source", undefined, { waypoint: { x: 250, y: 690 } });
  for (let height = 690.5; height <= 725; height += .5) {
    const waypoint = { x: 250, y: height };
    const next = routeConnection(start, end, [], "source", undefined, { waypoint, previous });
    assertClearRoute(next, start, end, [], "source");
    assertContinuousSpline(next);
    assert.ok(maximumDisplacement(renderedGeometry(previous.path).samples, renderedGeometry(next.path).samples) <= .6, "a half-pixel guide step cannot resize terminal handles by tens of pixels");
    previous = next;
  }
});

test("asymmetric guides derive their direction from the whole connection instead of a middle port", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 400, y: 0 };
  const left = routeConnection(start, end, [], "source", undefined, { waypoint: { x: 120, y: -80 } });
  const right = routeConnection(start, end, [], "source", undefined, { waypoint: { x: 280, y: -80 } });
  for (const route of [left, right]) {
    assertClearRoute(route, start, end, [], "source");
    assertContinuousSpline(route);
  }
  assert.ok(guideDirection(left).y < -.1, "the earlier guide still lies on the descending side of the arch");
  assert.ok(guideDirection(right).y > .1, "the later guide lies on the ascending side");
});

test("vertical and returning manual flows do not acquire extra horizontal turns at the guide", () => {
  for (const [start, waypoint, end] of [
    [{ x: 0, y: 0 }, { x: 0, y: 150 }, { x: 0, y: 300 }],
    [{ x: 400, y: 0 }, { x: 260, y: 100 }, { x: 0, y: 200 }]
  ]) {
    const route = routeConnection(start, end, [], "source", undefined, { waypoint });
    assertClearRoute(route, start, end, [], "source");
    assertStyle(route, "curved");
    assertContinuousSpline(route);
    assert.ok(guideDirection(route).x < 0, "the returning flow can point left through its guide");
    assert.equal(horizontalTurns(route), 2, "only the real endpoint port directions require horizontal reversals");
    const samples = renderedGeometry(route.path).samples;
    assert.ok(samples.slice(1).every((point, index) => point.y >= samples[index].y - EPSILON));
  }
});

test("near-port guides remain bounded without long-side spline bulges", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 500, y: 0 };
  for (const waypoint of [{ x: 490, y: 20 }, { x: 10, y: 20 }, { x: 499.99, y: .01 }]) {
    const route = routeConnection(start, end, [], "source", undefined, { waypoint });
    assertClearRoute(route, start, end, [], "source");
    assertStyle(route, "curved");
    assertContinuousSpline(route);
    const samples = renderedGeometry(route.path).samples;
    assert.ok(samples.every(point => point.y >= -24 && point.y <= waypoint.y + 24), "unbalanced guide intervals cannot create an oversized distant bulge");
  }
});

test("the actual vertical Playground route flows through its guide with one continuous curvature", () => {
  const source = card("review", 464, 90, 144, 83.671875);
  const target = card("publish", 464, 300, 144, 57.671875);
  const obstacles = [source, target, card("brief", 24, 90, 144, 70.671875), card("draft", 244, 90, 144, 57.671875), card("revise", 244, 300, 144, 57.671875), card("notify", 464, 480, 144, 57.671875)];
  const start = { x: 602.171875, y: 137.015625 };
  const end = { x: 469.828125, y: 344.015625 };
  const waypoint = { x: 660, y: 240 };
  const route = routeConnection(start, end, obstacles, source.id, target.id, { waypoint });
  assertClearRoute(route, start, end, obstacles, source.id, target.id);
  assertStyle(route, "curved");
  assertContinuousSpline(route);
  const direction = guideDirection(route);
  assert.ok(direction.x < 0 && direction.y > 0, "the nodule follows the real returning flow instead of emitting a new rightward line");
  const samples = renderedGeometry(route.path).samples;
  assert.ok(samples.slice(1).every((point, index) => point.y >= samples[index].y - 1), "the downward flow has no extra vertical reversal around its guide");
});

test("a guided return uses a clear exterior corridor instead of crossing its own earlier path", () => {
  const source = card("source", 379, 302, 111, 113);
  const target = card("target", 714, 344, 102, 98);
  const start = { x: 484, y: 389 };
  const end = { x: 720, y: 419 };
  const waypoint = { x: 353, y: 165 };
  const route = routeConnection(start, end, [source, target], source.id, target.id, { waypoint });
  assertClearRoute(route, start, end, [source, target], source.id, target.id);
  assertStyle(route, "curved");
  assertContinuousSpline(route);
  assert.equal(hasProperCrossing(renderedGeometry(route.path).samples), false, "the continuous output-to-input line cannot loop across itself");
  assert.deepEqual(route.midpoint, waypoint);
});

test("coincident and nearly coincident guide knots stay literal and finite", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 200, y: 100 };
  for (const waypoint of [start, end, { x: .000001, y: .000001 }]) {
    const route = routeConnection(start, end, [], "source", undefined, { waypoint });
    assertClearRoute(route, start, end, [], "source");
    assert.deepEqual(route.midpoint, waypoint);
    assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
  }
});

test("large finite spline coordinates cannot overflow into SVG control points", () => {
  for (const extent of [1e220, 1e250]) {
    const waypoint = { x: extent / 2, y: 100 };
    const route = routeConnection({ x: 0, y: 0 }, { x: extent, y: 0 }, [], "source", undefined, { waypoint });
    assert.deepEqual(route.midpoint, waypoint);
    assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
    assert.ok(route.curves.every(curve => [curve.start, curve.control1, curve.control2, curve.end].every(point => Number.isFinite(point.x) && Number.isFinite(point.y))));
  }
  assert.throws(() => routeConnection({ x: 0, y: 0 }, { x: 1.5e308, y: 1.5e308 }, [], "source", undefined, { waypoint: { x: 1.5e308, y: 0 } }), TypeError);
});

test("aligned, outside-span and vertical manual points remain on the actual rendered path", () => {
  for (const style of ["orthogonal", "curved"]) {
    for (const waypoint of [{ x: 50, y: 0 }, { x: 200, y: 0 }, { x: 100, y: 25 }, { x: -100, y: 25 }]) {
      const start = { x: 0, y: 0 };
      const end = { x: 100, y: waypoint.y ? 50 : 0 };
      const route = routeConnection(start, end, [], "source", undefined, { waypoint, style });
      assertClearRoute(route, start, end, [], "source");
      assertStyle(route, style);
      assert.deepEqual(route.midpoint, waypoint);
    }
  }
});

test("a curved return approach does not add a vertical ripple while all its joins progress upward", () => {
  const source = card("source", 244, 300, 144, 57.671875);
  const target = card("target", 244, 90, 144, 57.671875);
  const other = card("other", 24, 90, 144, 70.671875);
  const start = { x: 382.171875, y: 344.015625 };
  const end = { x: 249.828125, y: 134.015625 };
  const route = routeConnection(start, end, [source, target, other], source.id, target.id);
  assertClearRoute(route, start, end, [source, target, other], source.id, target.id);
  assertStyle(route, "curved");
  const samples = renderedGeometry(route.path).samples;
  for (let index = 1; index < samples.length; ++index) {
    assert.ok(samples[index].y <= samples[index - 1].y + EPSILON, "the upward return approach has no extra vertical wiggle");
  }
});

test("a card-covered authored waypoint stays exact with an honest finite obstructed route", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 80);
  const blocker = card("middle", 260, 40, 140, 200);
  const waypoint = { x: 320, y: 130 };
  for (const style of ["orthogonal", "curved"]) {
    const route = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id, { style, waypoint });
    assert.equal(route.obstructed, true);
    assert.deepEqual(route.midpoint, waypoint);
    assert.deepEqual(route.waypoint, waypoint);
    assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
    const geometry = renderedGeometry(route.path);
    if (style === "orthogonal") {
      assert.ok(geometry.lines.some(([from, to]) => {
        const closest = { x: Math.max(Math.min(from.x, to.x), Math.min(waypoint.x, Math.max(from.x, to.x))), y: Math.max(Math.min(from.y, to.y), Math.min(waypoint.y, Math.max(from.y, to.y))) };
        return Math.hypot(closest.x - waypoint.x, closest.y - waypoint.y) <= EPSILON;
      }), "the literal covered guide lies exactly on a rendered line segment");
    } else {
      assert.ok(geometry.samples.some(point => Math.hypot(point.x - waypoint.x, point.y - waypoint.y) < .02));
    }
  }
});

test("style changes discard incompatible retained geometry", () => {
  const source = card("source", 0, 80);
  const target = card("target", 500, 180);
  const obstacles = [source, target];
  const previous = routeConnection(output(source), input(target), obstacles, source.id, target.id);
  const orthogonal = routeConnection(output(source), input(target), obstacles, source.id, target.id, { previous, style: "orthogonal" });
  assertClearRoute(orthogonal, output(source), input(target), obstacles, source.id, target.id);
  assertStyle(orthogonal, "orthogonal");
  const curved = routeConnection(output(source), input(target), obstacles, source.id, target.id, { previous: orthogonal, style: "curved" });
  assertStyle(curved, "curved");
});

test("clear forward routes retain the original flowing cubic with horizontal endpoint tangents", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 180);
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, [source, target], source.id, target.id);

  assertClearRoute(route, start, end, [source, target], source.id, target.id);
  assert.equal(route.curves.length, 1);
  assert.equal(route.curves[0].control1.y, route.curves[0].start.y);
  assert.equal(route.curves[0].control2.y, route.curves[0].end.y);
  assert.ok(route.curves[0].control1.x > route.curves[0].start.x);
  assert.ok(route.curves[0].control2.x < route.curves[0].end.x);
});

test("short forward portal spans remain monotonic without curled or reversing handles", () => {
  const source = card("source", 0, 80);
  const target = card("target", 220, 100);
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, [source, target], source.id, target.id);
  const samples = renderedGeometry(route.path).samples;

  assertClearRoute(route, start, end, [source, target], source.id, target.id);
  for (let index = 1; index < samples.length; ++index) {
    assert.ok(samples[index].x >= samples[index - 1].x - EPSILON, "the forward curve never doubles back");
  }
});

test("large direct compression rebuilds compact handles instead of retaining a wide S curve", () => {
  const source = card("source", 0, 0);
  const target = card("target", 2000, 0);
  const original = routeConnection(output(source), input(target), [source, target], source.id, target.id);
  const moved = { ...source, left: 1800, top: 300 };
  const route = routeConnection(output(moved), input(target), [moved, target], source.id, target.id, { previous: original });

  assertClearRoute(route, output(moved), input(target), [moved, target], source.id, target.id);
  assert.equal(route.curves.length, 1);
  const curve = route.curves[0];
  assert.ok(curve.control1.x >= curve.start.x && curve.control1.x <= curve.end.x);
  assert.ok(curve.control2.x >= curve.start.x && curve.control2.x <= curve.end.x);
  assert.equal(horizontalTurns(route), 0, "compressing a forward link cannot produce a reversing S curve");
  assert.ok(route.bounds.width <= input(target).x - output(moved).x + EPSILON);
});

test("hundreds of fractional drags cannot accumulate obsolete direct handles", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 200);
  let previous = routeConnection(output(source), input(target), [source, target], source.id, target.id);
  for (let step = 1; step <= 400; ++step) {
    const moved = { ...source, left: step * .5 };
    const next = routeConnection(output(moved), input(target), [moved, target], source.id, target.id, { previous });
    const curve = next.curves[0];
    assert.equal(next.curves.length, 1);
    assert.ok(curve.control1.x <= curve.control2.x, "handles stay ordered for the current portal span");
    previous = next;
  }

  const moved = { ...source, left: 200 };
  assertClearRoute(previous, output(moved), input(target), [moved, target], source.id, target.id);
  assert.equal(horizontalTurns(previous), 0);
});

test("backward and self routes keep one broad return loop when an unrelated route exists", () => {
  const obstacle = card("a", 0, 0, 102.390625, 55.015625);
  const start = { x: 96.5625, y: 42.1875 };
  const end = { x: 5.828125, y: 42.1875 };
  const far = routeConnection({ x: -100, y: -300 }, { x: 300, y: -300 }, [], "far");
  const route = routeConnection(start, end, [obstacle], obstacle.id, obstacle.id, { occupied: [far] });

  assertClearRoute(route, start, end, [obstacle], obstacle.id, obstacle.id);
  assert.equal(horizontalTurns(route), 2, "return links need two broad horizontal turns rather than two curled lobes");
  assert.ok(route.curves.length <= 3, "a simple return uses a few intentional sections");
  assert.ok(maximumJoinAngle(route) < 4);
});

test("rounded detours avoid a card between the endpoints instead of crossing its body", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 80);
  const blocker = card("middle", 220, 40, 140, 180);
  const obstacles = [source, blocker, target];
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, obstacles, source.id, target.id);

  assertClearRoute(route, start, end, obstacles, source.id, target.id);
  assert.match(route.path, /C/);
  assert.ok(route.curves.some(curve => Math.hypot(curve.end.x - curve.start.x, curve.end.y - curve.start.y) > 24
    && Math.abs(curve.control1.x - curve.control2.x) > 1 && Math.abs(curve.control1.y - curve.control2.y) > 1), "detours use broad flowing bends rather than fixed tiny elbows");
  assert.ok(route.points.some(point => point.y < blocker.top || point.y > blocker.top + blocker.height));
  assert.ok(route.curves.length <= 3, "a single blocker receives a compact smooth detour");
  assert.ok(maximumJoinAngle(route) < 4);
});

test("large relative corridor motion replans compact geometry and retains smooth joins", () => {
  const source = card("source", 0, 0);
  const target = card("target", 800, 0);
  const blocker = card("middle", 350, -100, 144, 300);
  const previous = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id);
  const moved = { ...source, left: -200, top: -500 };
  const obstacles = [moved, blocker, target];
  const route = routeConnection(output(moved), input(target), obstacles, source.id, target.id, { previous });
  const fresh = routeConnection(output(moved), input(target), obstacles, source.id, target.id);

  assertClearRoute(route, output(moved), input(target), obstacles, source.id, target.id);
  assert.ok(maximumJoinAngle(route) < 4, "relative movement cannot kink adjacent cubic sections");
  assert.ok(route.bounds.width <= fresh.bounds.width * 1.1 + 1);
  assert.ok(route.bounds.height <= fresh.bounds.height * 1.1 + 1);
  assert.ok(route.curves.length <= fresh.curves.length + 1, "large movement retires a now-unnecessary old detour");
});

test("an unrelated card leaving an input portal restores a smooth return route after temporary crowding", () => {
  const source = card("source", 244, 300, 144, 57.671875);
  const target = card("target", 244, 90, 144, 57.671875);
  const start = { x: 382.171875, y: 344.015625 };
  const end = { x: 249.828125, y: 134.015625 };
  let previous;
  let temporarilyBlocked = false;

  for (let step = 0; step <= 30; ++step) {
    const moving = card("moving", 24 + 143.2157 * step / 30, 90 + 78.11765 * step / 30, 144, 70.671875);
    const obstacles = [source, target, moving];
    previous = routeConnection(start, end, obstacles, source.id, target.id, { previous });
    temporarilyBlocked ||= previous.obstructed;

    if (step === 30) {
      assertClearRoute(previous, start, end, obstacles, source.id, target.id);
      assert.ok(maximumJoinAngle(previous) < 4, "temporary narrow routing cannot leave permanent square corners after the portal opens");
      assert.ok(previous.curves.some(curve => Math.abs(curve.control1.x - curve.control2.x) > 1
        && Math.abs(curve.control1.y - curve.control2.y) > 1), "the recovered route includes actual broad curves");
    }
  }

  assert.equal(temporarilyBlocked, true, "the moving card genuinely passes across the fixed input portal");
});

test("painted card bounds include their expanded lower and right edges during cubic collision checks", () => {
  const source = card("source", 0, 190, 100, 90);
  const target = card("target", 400, 190, 100, 90);
  const blocker = card("resized", 220, 181.5078, 100, 55.0156);
  const obstacles = [source, blocker, target];
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, obstacles, source.id, target.id);

  assertClearRoute(route, start, end, obstacles, source.id, target.id);
});

test("occupied routes separate sustained shared corridors while permitting short common port stems", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 80);
  const obstacles = [source, target];
  const start = output(source);
  const end = input(target);
  const first = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "first" });
  const second = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "second", occupied: [first] });

  assertClearRoute(first, start, end, obstacles, source.id, target.id);
  assertClearRoute(second, start, end, obstacles, source.id, target.id);
  assert.notEqual(first.path, second.path);
  assert.ok(Math.abs(first.midpoint.y - second.midpoint.y) >= 12, "the long shared span receives a distinct nearby lane");
  assert.deepEqual(first.points[0], second.points[0]);
  assert.deepEqual(first.points.at(-1), second.points.at(-1));

  const far = translateRoutedConnection(first, { x: 0, y: 300 });
  const ordered = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "second", occupied: [first, far] });
  const reversed = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "second", occupied: [far, first] });
  assert.deepEqual(reversed, ordered, "reservation ordering cannot flip lane assignment");
});

test("tiny repeated drags retain actual curve geometry and marker parameters without corridor reversals", () => {
  const initialSource = card("source", 0, 80);
  const target = card("target", 440, 80);
  const blocker = card("middle", 220, 40, 140, 180);
  let source = initialSource;
  let previous = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id);
  const topology = previous.topology;
  const marker = previous.marker;
  let beforeSamples = renderedGeometry(previous.path).samples;

  for (let step = 1; step <= 40; ++step) {
    const displacement = step <= 20 ? step * .5 : (40 - step) * .5;
    source = { ...initialSource, left: initialSource.left + displacement };
    const next = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id, { previous });
    const afterSamples = renderedGeometry(next.path).samples;

    assertClearRoute(next, output(source), input(target), [source, blocker, target], source.id, target.id);
    assert.equal(next.topology, topology);
    assert.deepEqual(next.marker, marker, "a clear marker retains its curve parameter");
    assert.ok(maximumDisplacement(beforeSamples, afterSamples) <= .6, "a half-pixel node step cannot jump the route to a distant run");
    assert.ok(Math.hypot(next.midpoint.x - previous.midpoint.x, next.midpoint.y - previous.midpoint.y) <= .6);

    beforeSamples = afterSamples;
    previous = next;
  }
});

test("a tiny vertical-return move preserves clear broad curve geometry across smoothing cost ties", () => {
  const obstacles = [
    card("brief", 24, 90, 144, 70.671875),
    card("draft", 244, 90, 144, 57.671875),
    card("review", 469.9783011869436, 91.19564199306137, 144, 83.671875),
    card("revise", 244, 300, 144, 57.671875),
    card("publish", 464, 300, 144, 57.671875),
    card("notify", 464, 480, 144, 57.671875),
  ];
  const start = { x: 608.150176186944, y: 138.21126699306126 };
  const end = { x: 469.828125, y: 344.015625 };
  const previous = routeConnection(start, end, obstacles, "review", "publish");
  assertContinuousSpline(previous);
  const delta = { x: 0.373643824184, y: 0.07475613132783 };
  const moved = obstacles.map((obstacle) =>
    obstacle.id === "review" ? { ...obstacle, left: obstacle.left + delta.x, top: obstacle.top + delta.y } : obstacle,
  );
  const nextStart = { x: start.x + delta.x, y: start.y + delta.y };
  const next = routeConnection(nextStart, end, moved, "review", "publish", { previous });

  assertClearRoute(next, nextStart, end, moved, "review", "publish");
  assertStyle(next, "curved");
  assertContinuousSpline(next);
  assert.ok(
    maximumDisplacement(renderedGeometry(previous.path).samples, renderedGeometry(next.path).samples) <= 0.6,
    "a clear curve cannot jump to a different bend family after a fractional drag",
  );
});

test("new markers leave breathing room near cards while retained markers keep their safe parameters", () => {
  const initialSource = card("source", 0, 100, 144, 200);
  const target = card("target", 0, 350, 144, 100);
  let source = initialSource;
  let previous = routeConnection(output(source), input(target), [source, target], source.id, target.id);
  const marker = previous.marker;

  for (let step = 1; step <= 20; ++step) {
    source = { ...initialSource, top: initialSource.top + step * .5 };
    const next = routeConnection(output(source), input(target), [source, target], source.id, target.id, { previous });

    assertClearRoute(next, output(source), input(target), [source, target], source.id, target.id);
    assert.deepEqual(next.marker, marker, "a near-card marker does not jump to another run after a tiny drag");
    assert.ok(Math.hypot(next.midpoint.x - previous.midpoint.x, next.midpoint.y - previous.midpoint.y) <= .6);
    previous = next;
  }
});

test("self-loop breathing room does not consume the actual safe caption budget", () => {
  const obstacle = card("a", 40, 40, 144, 95.796875);
  const start = { x: 178.171875, y: 112.578125 };
  const end = { x: 45.828125, y: 102.578125 };
  const route = routeConnection(start, end, [obstacle], obstacle.id, obstacle.id);

  assertClearRoute(route, start, end, [obstacle], obstacle.id, obstacle.id);
  assert.ok(route.captionMaxWidth >= 16, "caption width uses the actual safe twelve-pixel horizontal budget");
  assert.notEqual(fitGraphText("Alternate · Link", route.captionMaxWidth, value => Array.from(value).length * 6), "", "available caption space retains visible fitted text");
});

test("lane alternatives also separate long vertical detours", () => {
  const source = card("source", 0, 100);
  const target = card("target", 0, 400);
  const blocker = card("middle", 0, 240, 144, 100);
  const obstacles = [source, blocker, target];
  const start = output(source);
  const end = input(target);
  const first = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "first" });
  const second = routeConnection(start, end, obstacles, source.id, target.id, { laneKey: "second", occupied: [first] });

  assertClearRoute(first, start, end, obstacles, source.id, target.id);
  assertClearRoute(second, start, end, obstacles, source.id, target.id);
  assert.notEqual(first.path, second.path);
  const channel = route => renderedGeometry(route.path).samples.filter(point => point.y > 220 && point.y < 280);
  const firstChannel = channel(first);
  const secondChannel = channel(second);
  const centerX = points => points.reduce((sum, point) => sum + point.x, 0) / points.length;
  assert.ok(Math.abs(centerX(firstChannel) - centerX(secondChannel)) >= 10, "the shared vertical run receives a different lane");
});

test("unknown mutable reservation objects are read again instead of retaining a stale prepared corridor", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 80);
  const obstacles = [source, target];
  const start = output(source);
  const end = input(target);
  const original = routeConnection(start, end, obstacles, source.id, target.id);
  const external = structuredClone(original);
  const separated = routeConnection(start, end, obstacles, source.id, target.id, { occupied: [external] });

  assert.notEqual(separated.path, original.path);
  Object.assign(external, translateRoutedConnection(external, { x: 0, y: 300 }));
  const clear = routeConnection(start, end, obstacles, source.id, target.id, { occupied: [external] });
  assert.equal(clear.path, original.path, "a moved external reservation no longer occupies the old lane");
});

test("retention reconsiders a newly substantial occupied overlap after a large endpoint move", () => {
  const source = card("source", 0, 80);
  const target = card("target", 600, 80);
  const previous = routeConnection(output(source), input(target), [source, target], source.id, target.id);
  const movedSource = { ...source, top: source.top + 100 };
  const movedTarget = { ...target, top: target.top + 100 };
  const occupied = routeConnection(output(movedSource), input(movedTarget), [movedSource, movedTarget], source.id, target.id);
  const next = routeConnection(output(movedSource), input(movedTarget), [movedSource, movedTarget], source.id, target.id, { previous, occupied: [occupied], laneKey: "moved" });

  assertClearRoute(next, output(movedSource), input(movedTarget), [movedSource, movedTarget], source.id, target.id);
  assert.notEqual(next.path, translateRoutedConnection(previous, { x: 0, y: 100 }).path);
  assert.ok(Math.abs(next.midpoint.y - occupied.midpoint.y) >= 12);
});

test("equal endpoint translations transport controls, guides and markers before validating retained curves", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 80);
  const blocker = card("middle", 220, 40, 140, 180);
  const original = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id);
  const delta = { x: 37.25, y: -14.5 };
  const moved = [source, blocker, target].map(obstacle => ({ ...obstacle, left: obstacle.left + delta.x, top: obstacle.top + delta.y }));
  const translated = translateRoutedConnection(original, delta);
  const retained = routeConnection(output(moved[0]), input(moved[2]), moved, source.id, target.id, { previous: original });

  assertClearRoute(retained, output(moved[0]), input(moved[2]), moved, source.id, target.id);
  assert.equal(retained.topology, original.topology);
  assert.deepEqual(retained.marker, original.marker);
  assert.ok(maximumDisplacement(renderedGeometry(translated.path).samples, renderedGeometry(retained.path).samples) < .001);
});

test("fractional measurement noise during group translation cannot leave middle corridor tracks behind", () => {
  const source = card("source", 0, 80);
  const target = card("target", 440, 80);
  const blocker = card("middle", 220, 40, 140, 180);
  const original = routeConnection(output(source), input(target), [source, blocker, target], source.id, target.id);
  const delta = { x: 8, y: 5 };
  const moved = [source, blocker, target].map(obstacle => ({ ...obstacle, left: obstacle.left + delta.x, top: obstacle.top + delta.y }));
  const end = { x: input(moved[2]).x + .00001, y: input(moved[2]).y - .00001 };
  const translated = translateRoutedConnection(original, delta);
  const retained = routeConnection(output(moved[0]), end, moved, source.id, target.id, { previous: original });

  assertClearRoute(retained, output(moved[0]), end, moved, source.id, target.id);
  assert.equal(retained.topology, original.topology);
  assert.deepEqual(retained.marker, original.marker);
  assert.ok(maximumDisplacement(renderedGeometry(translated.path).samples, renderedGeometry(retained.path).samples) < .001);
});

test("backward, vertical and self connections travel around their endpoint cards", () => {
  const scenarios = [
    [card("source", 440, 80), card("target", 0, 80)],
    [card("source", 100, 20, 144, 90), card("target", 100, 240, 144, 90)],
    [card("same", 100, 80, 144, 120)]
  ];
  for (const obstacles of scenarios) {
    const source = obstacles[0];
    const target = obstacles.at(-1);
    const start = output(source);
    const end = input(target);
    const route = routeConnection(start, end, obstacles, source.id, target.id);

    assertClearRoute(route, start, end, obstacles, source.id, target.id);
  }
});

test("multiple staggered blockers are avoided without re-entering either endpoint card", () => {
  const source = card("source", 0, 100);
  const target = card("target", 820, 100);
  const obstacles = [source, target,
    card("first", 200, 50, 120, 210), card("second", 420, -60, 110, 200), card("third", 620, 140, 100, 200)
  ];
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, obstacles, source.id, target.id);

  assertClearRoute(route, start, end, obstacles, source.id, target.id);
});

test("a source corridor and another blocker require several successive detours", () => {
  const source = card("source", 0, 100);
  const target = card("target", 900, 100);
  const obstacles = [
    source,
    target,
    card("above-exit", 150, -20, 300, 100),
    card("below-exit", 150, 220, 300, 100),
    card("central", 500, 80, 150, 140),
  ];
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, obstacles, source.id, target.id);

  assertClearRoute(route, start, end, obstacles, source.id, target.id);
  const central = obstacles.find((obstacle) => obstacle.id === "central");
  const passage = renderedGeometry(route.path).samples.filter((point) => {
    return point.x > central.left && point.x < central.left + central.width;
  });
  assert.ok(passage.length > 0);
  assert.ok(
    passage.every((point) => point.y <= central.top - 2 || point.y >= central.top + central.height + 2),
    "the actual painted curve clears the central card after leaving the source corridor",
  );
});

test("narrow gaps relax clearance while keeping curves, markers and captions outside actual cards", () => {
  const source = card("source", 0, 80);
  const target = card("target", 160, 80);
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, [source, target], source.id, target.id);

  assertClearRoute(route, start, end, [source, target], source.id, target.id);
  assert.ok(route.points.some(point => point.y < source.top || point.y > source.top + source.height), "the marker receives free space beyond the narrow gap");
});

test("a free pointer endpoint uses the same obstacle-aware route without requiring a target card", () => {
  const source = card("source", -180, -40);
  const obstacles = [source, card("blocker", 40, -60, 100, 160)];
  const start = output(source);
  const end = { x: 360, y: 80 };
  const route = routeConnection(start, end, obstacles, source.id);

  assertClearRoute(route, start, end, obstacles, source.id);
});

test("geometry is deterministic under obstacle reordering and never mutates its inputs", () => {
  const source = card("source", -240, 100);
  const target = card("target", 440, 300);
  const obstacles = [source, target, card("first", 0, 40), card("second", 180, 230)];
  const start = output(source);
  const end = input(target);
  const before = structuredClone({ start, end, obstacles });
  const expected = routeConnection(start, end, obstacles, source.id, target.id);

  assertClearRoute(expected, start, end, obstacles, source.id, target.id);
  assert.deepEqual(routeConnection(start, end, [...obstacles].reverse(), source.id, target.id), expected);
  assert.deepEqual({ start, end, obstacles }, before);
});

test("overlapping cards that block endpoint escape return an explicit finite fallback", () => {
  const source = card("source", 0, 80);
  const target = card("target", 400, 80);
  const obstacles = [source, target, card("overlap", 120, 70, 100, 120)];
  const start = output(source);
  const end = input(target);
  const route = routeConnection(start, end, obstacles, source.id, target.id);

  assert.equal(route.obstructed, true);
  assert.equal(route.captionMaxWidth, 0);
  assert.deepEqual(route.points[0], start);
  assert.deepEqual(route.points.at(-1), end);
  assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
  assert.ok(Object.values(route.bounds).every(Number.isFinite));
});

test("touching and sub-stroke walls block escape rather than painting along card borders", () => {
  for (const gap of [0, 2]) {
    const source = card("source", 0, 0, 100, 100);
    const target = card("target", 300, 0, 100, 100);
    const obstacles = [source, card("wall", 100 + gap, -100, 50, 300), target];
    const start = { x: 94, y: 50 };
    const end = { x: 306, y: 50 };
    const route = routeConnection(start, end, obstacles, source.id, target.id);

    assert.equal(route.obstructed, true);
    assert.equal(route.captionMaxWidth, 0);
    assert.deepEqual(route.points[0], start);
    assert.deepEqual(route.points.at(-1), end);
    assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
  }
});

test("a sub-stroke gap cannot report success by painting the neighboring card", () => {
  const source = card("source", 0, 0, 100, 100);
  const target = card("target", 103, 0, 100, 100);
  const route = routeConnection({ x: 94, y: 50 }, { x: 109, y: 50 }, [source, target], source.id, target.id);

  assert.equal(route.obstructed, true);
  assert.equal(route.captionMaxWidth, 0);
  assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
});

test("coincident anchors and zero-sized detached cards produce finite transient geometry", () => {
  const point = { x: 0, y: 0 };
  const obstacles = [card("source", 0, 0, 0, 0), card("target", 0, 0, 0, 0), card("other", 0, 0, 0, 0)];
  const route = routeConnection(point, point, obstacles, "source", "target");

  assert.deepEqual(route.points[0], point);
  assert.deepEqual(route.points.at(-1), point);
  assert.doesNotMatch(route.path, /NaN|Infinity|undefined/);
  assert.ok(Object.values(route.midpoint).every(Number.isFinite));
  assert.ok(Object.values(route.bounds).every(Number.isFinite));
});

test("500 cards use a bounded detour without a coordinate-product search", { timeout: 5000 }, () => {
  const obstacles = Array.from({ length: 500 }, (_, index) => card(`node-${index}`, index % 25 * 180, Math.floor(index / 25) * 120, 144, 80));
  const source = obstacles[0];
  const target = obstacles.at(-1);
  const start = output(source);
  const end = input(target);
  const before = performance.now();
  const route = routeConnection(start, end, obstacles, source.id, target.id);
  const elapsed = performance.now() - before;

  assertClearRoute(route, start, end, obstacles, source.id, target.id);
  assert.ok(elapsed < 2000, `500-card route completed in ${elapsed.toFixed(1)}ms`);
});

test("nonfinite anchors and malformed obstacle bounds are rejected at the pure API boundary", () => {
  assert.throws(() => routeConnection({ x: NaN, y: 0 }, { x: 10, y: 0 }, [], "source"), TypeError);
  assert.throws(() => routeConnection({ x: 0, y: 0 }, { x: 10, y: 0 }, [card("invalid", 0, 0, -1, 10)], "source"), TypeError);
  assert.throws(() => routeConnection({ x: -Number.MAX_VALUE, y: 0 }, { x: Number.MAX_VALUE, y: 0 }, [], "source"), TypeError);
});

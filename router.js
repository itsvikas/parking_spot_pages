/* Pure walking routes over the declared, bidirectional lane graph. */
(function (root) {
  'use strict';
  const START_RADIUS = 400;
  const NODE_JOIN = 80;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const length = points => points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);
  const finitePoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

  function buildRouter(graph) {
    const nodes = graph.nodes || [];
    const ids = nodes.map(n => n.id);
    const adjacency = new Map(ids.map(id => [id, []]));
    const edges = (graph.lanes || []).map((lane, index) => {
      if (!adjacency.has(lane.a) || !adjacency.has(lane.b) || lane.points.length < 2 || !lane.points.every(finitePoint)) {
        throw new Error('Invalid lane geometry or node reference.');
      }
      const cumulative = [0];
      lane.points.slice(1).forEach((p, i) => cumulative.push(cumulative[i] + distance(lane.points[i], p)));
      const edge = { ...lane, index, cumulative, length: cumulative.at(-1) };
      adjacency.get(lane.a).push({ to: lane.b, edge, reverse: false });
      adjacency.get(lane.b).push({ to: lane.a, edge, reverse: true });
      return edge;
    });

    function pointAt(edge, along) {
      if (along <= 0) return edge.points[0].slice();
      if (along >= edge.length) return edge.points.at(-1).slice();
      for (let i = 1; i < edge.points.length; i++) {
        if (edge.cumulative[i] < along) continue;
        const a = edge.points[i - 1], b = edge.points[i];
        const segmentLength = edge.cumulative[i] - edge.cumulative[i - 1];
        const t = segmentLength ? (along - edge.cumulative[i - 1]) / segmentLength : 0;
        return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      }
      return edge.points.at(-1).slice();
    }

    function slice(edge, start, end) {
      if (start > end) return slice(edge, end, start).reverse();
      return [pointAt(edge, start), ...edge.points.filter((_, i) => edge.cumulative[i] > start && edge.cumulative[i] < end), pointAt(edge, end)];
    }

    function projections(point) {
      return edges.map(edge => {
        let best = null;
        for (let i = 1; i < edge.points.length; i++) {
          const a = edge.points[i - 1], b = edge.points[i];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const squared = dx * dx + dy * dy;
          const t = squared ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / squared)) : 0;
          const p = [a[0] + t * dx, a[1] + t * dy];
          const d = distance(point, p);
          if (!best || d < best.distance) best = { edge, point: p, distance: d, along: edge.cumulative[i - 1] + t * Math.sqrt(squared) };
        }
        return best;
      }).sort((a, b) => a.distance - b.distance);
    }

    function route(from, to, options = {}) {
      if (!finitePoint(from) || !finitePoint(to)) throw new TypeError('Route endpoints must be finite coordinate pairs.');
      if (!edges.length) return null;
      const startRadius = options.startRadius ?? START_RADIUS;
      const exits = options.exits || [];
      if (!exits.every(finitePoint)) throw new TypeError('Lift exits must be finite coordinate pairs.');
      const target = projections(to)[0];
      const candidates = [];
      const starts = exits.length ? exits : [from];
      for (const start of starts) {
        const base = exits.length ? [from, start] : [from];
        const snaps = projections(start);
        const chosen = exits.length || startRadius === 0 ? snaps.slice(0, 1) : snaps.filter((p, i) => i === 0 || p.distance <= startRadius);
        for (const projection of chosen) {
          const lead = [...base, projection.point];
          candidates.push({ ...projection, lead, cost: length(lead) });
        }
        if (startRadius !== 0) {
          for (const edge of edges) edge.points.forEach((point, i) => {
            if (distance(start, point) <= NODE_JOIN) {
              const lead = [...base, point];
              candidates.push({ edge, point, along: edge.cumulative[i], lead, cost: length(lead) });
            }
          });
        }
      }
      const costs = new Map(ids.map(id => [id, Infinity]));
      const paths = new Map();
      const visited = new Set();
      const seed = (id, cost, path) => {
        if (cost < costs.get(id)) { costs.set(id, cost); paths.set(id, path); }
      };
      for (const c of candidates) {
        seed(c.edge.a, c.cost + c.along, [...c.lead, ...slice(c.edge, c.along, 0)]);
        seed(c.edge.b, c.cost + c.edge.length - c.along, [...c.lead, ...slice(c.edge, c.along, c.edge.length)]);
      }
      for (let iteration = 0; iteration < ids.length; iteration++) {
        let nearest = null, best = Infinity;
        for (const id of ids) if (!visited.has(id) && costs.get(id) < best) { nearest = id; best = costs.get(id); }
        if (nearest === null) break;
        visited.add(nearest);
        for (const step of adjacency.get(nearest)) {
          const cost = best + step.edge.length;
          if (cost < costs.get(step.to)) {
            costs.set(step.to, cost);
            paths.set(step.to, [...paths.get(nearest), ...(step.reverse ? step.edge.points.slice().reverse() : step.edge.points)]);
          }
        }
      }
      const edge = target.edge;
      const viaA = costs.get(edge.a) + target.along;
      const viaB = costs.get(edge.b) + edge.length - target.along;
      let bestCost = Math.min(viaA, viaB), result = null;
      if (Number.isFinite(bestCost)) {
        const id = viaA <= viaB ? edge.a : edge.b;
        result = [...paths.get(id), ...slice(edge, id === edge.a ? 0 : edge.length, target.along), to];
      }
      for (const c of candidates) {
        if (c.edge.index !== edge.index) continue;
        const cost = c.cost + Math.abs(c.along - target.along);
        if (cost <= bestCost) { bestCost = cost; result = [...c.lead, ...slice(edge, c.along, target.along), to]; }
      }
      if (!result) return null;
      const inner = result.slice(1, -1);
      const clean = inner.filter((p, i) => distance(p, i ? inner[i - 1] : from) > 0.5 && distance(p, to) > 0.5);
      const points = [from.slice(), ...clean.map(p => p.slice()), to.slice()];
      return { points, length: length(points) };
    }
    return { route };
  }
  const api = { buildRouter, START_RADIUS, NODE_JOIN };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ParkingRouter = api;
})(typeof window !== 'undefined' ? window : globalThis);

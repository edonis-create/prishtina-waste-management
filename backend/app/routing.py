import math
from ortools.constraint_solver import pywrapcp, routing_enums_pb2
from sqlalchemy import select
from .models import Container, Route, Stop, Vehicle
from .roads import DistanceModel
from .seed import DEPOT

SERVICE = 45
MPS = 7


def optimize(db, state, threshold, approx=False):
    vehicles = list(
        db.scalars(
            select(Vehicle)
            .where(Vehicle.status.in_(["Ready", "Complete"]))
            .order_by(Vehicle.id)
        )
    )
    if not vehicles:
        raise ValueError(
            "Release a vehicle or finish its current route before planning."
        )
    reserved = select(Stop.device).where(Stop.done.is_(False))
    bins = list(
        db.scalars(
            select(Container)
            .where(
                Container.online,
                Container.fill >= threshold,
                Container.id.not_in(reserved),
            )
            .order_by(Container.fill.desc(), Container.id)
        )
    )
    # Pack once, then both strategies must serve exactly the same feasible subset.
    groups = [[] for _ in vehicles]
    remaining = [v.capacity - v.load for v in vehicles]
    selected, demands, skipped = [], [], []
    for b in bins:
        vol = math.ceil(b.fill / 100 * b.capacity)
        feasible = [i for i, space in enumerate(remaining) if space >= vol]
        if not feasible:
            skipped.append(b.id)
            continue
        k = max(feasible, key=remaining.__getitem__)
        remaining[k] -= vol
        groups[k].append(len(selected))
        selected.append(b)
        demands.append(vol)
    n = len(selected)
    if not n:
        raise ValueError(
            "No eligible online containers fit the available fleet at this threshold."
        )
    starts = list(range(n, n + len(vehicles)))
    end = n + len(vehicles)
    model = DistanceModel(
        [(b.lat, b.lon) for b in selected]
        + [(v.lat, v.lon) for v in vehicles]
        + [DEPOT],
        approx,
    )
    matrix = [[model.distance(i, j) for j in range(end + 1)] for i in range(end + 1)]

    def length(order, k):
        return (
            sum(matrix[a][b] for a, b in zip([starts[k]] + order, order + [end]))
            if order
            else 0
        )

    baseline = []
    for k, group in enumerate(groups):
        todo, order = group.copy(), []
        pos = starts[k]
        while todo:
            pos = min(todo, key=lambda j: matrix[pos][j])
            order.append(pos)
            todo.remove(pos)
        baseline.append(order)
    manager = pywrapcp.RoutingIndexManager(
        end + 1, len(vehicles), starts, [end] * len(vehicles)
    )
    solver = pywrapcp.RoutingModel(manager)
    cb = solver.RegisterTransitCallback(
        lambda i, j: matrix[manager.IndexToNode(i)][manager.IndexToNode(j)]
    )
    solver.SetArcCostEvaluatorOfAllVehicles(cb)
    dcb = solver.RegisterUnaryTransitCallback(
        lambda i: demands[manager.IndexToNode(i)] if manager.IndexToNode(i) < n else 0
    )
    solver.AddDimensionWithVehicleCapacity(
        dcb, 0, [v.capacity - v.load for v in vehicles], True, "Litres"
    )
    params = pywrapcp.DefaultRoutingSearchParameters()
    params.local_search_metaheuristic = (
        routing_enums_pb2.LocalSearchMetaheuristic.GREEDY_DESCENT
    )
    params.time_limit.seconds = 2
    initial = solver.ReadAssignmentFromRoutes(baseline, True)
    sol = (
        solver.SolveFromAssignmentWithParameters(initial, params)
        if initial
        else solver.SolveWithParameters(params)
    )
    if not sol:
        raise ValueError("The routing solver did not produce a feasible assignment.")
    routes = []
    for k, v in enumerate(vehicles):
        order = []
        idx = solver.Start(k)
        while not solver.IsEnd(idx):
            node = manager.IndexToNode(idx)
            if node < n:
                order.append(node)
            idx = sol.Value(solver.NextVar(idx))
        if not order:
            continue
        pairs = list(zip([starts[k]] + order, order + [end]))
        routes.append(
            {
                "vehicle": v.id,
                "start": [v.lat, v.lon],
                "stops": [selected[i].id for i in order],
                "demands": [demands[i] for i in order],
                "distance": length(order, k),
                "legs": [model.leg(a, b) for a, b in pairs],
                "lengths": [matrix[a][b] for a, b in pairs],
            }
        )
    before = sum(length(order, k) for k, order in enumerate(baseline))
    after = sum(r["distance"] for r in routes)
    state.plan = {
        "threshold": threshold,
        "baseline": before,
        "optimized": after,
        "improvement": 100 * (before - after) / before if before else 0,
        "minutes": (after / MPS + n * SERVICE) / 60,
        "baselineMinutes": (before / MPS + n * SERVICE) / 60,
        "count": n,
        "skipped": skipped,
        "model": model.name,
        "routes": routes,
        "time": state.clock,
    }
    return state.plan


def assign(db, state, vehicle_id):
    if not state.plan:
        raise ValueError("Generate a route plan first.")
    item = next((r for r in state.plan["routes"] if r["vehicle"] == vehicle_id), None)
    v = db.get(Vehicle, vehicle_id)
    if item is None or v is None or v.status not in ("Ready", "Complete"):
        raise ValueError("This vehicle has no available plan to assign.")
    if [v.lat, v.lon] != item["start"] or sum(item["demands"]) > v.capacity - v.load:
        raise ValueError("Vehicle state changed. Generate a fresh route plan.")
    if any(
        db.get(Container, id).collected
        and db.get(Container, id).collected >= state.plan["time"]
        for id in item["stops"]
    ):
        raise ValueError("A planned container was collected. Generate a fresh plan.")
    existing = db.scalar(select(Route).where(Route.vehicle == v.id))
    if existing:
        db.query(Stop).filter_by(route=existing.id).delete()
        db.delete(existing)
        db.flush()
    route = Route(
        vehicle=v.id,
        distance=item["distance"],
        remaining=item["distance"],
        leg=0,
        geometry=item["legs"],
        lengths=item["lengths"],
        model=state.plan["model"],
    )
    db.add(route)
    db.flush()
    for i, (device, demand) in enumerate(zip(item["stops"], item["demands"])):
        db.add(Stop(route=route.id, position=i, device=device, demand=demand))
    v.status = "Assigned"

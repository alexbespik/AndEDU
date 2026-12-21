"""kind "flow": a pipe, hose or tank that the student sees, with water moving through it.

Steady, frictionless, incompressible flow along one pipe (continuity + Bernoulli). The browser
(`src/simulations/FlowSim.jsx`) evaluates the expressions with its own small interpreter and
solves the same equations as `solve()` below, which the validator uses to reject specs whose
default settings are not physical (negative absolute pressure, no flow, a pipe of zero width).
"""
import ast
import math
import re
from typing import Any, Dict, List, Tuple

MAX_NODES = 16
MAX_SCENERY = 8
SCENERY_TYPES = {"wall", "box", "ground"}
P_ATM = 101325.0

_FUNCS = {
    "sin": math.sin, "cos": math.cos, "tan": math.tan, "asin": math.asin, "acos": math.acos, "atan": math.atan,
    "atan2": math.atan2, "sinh": math.sinh, "cosh": math.cosh, "tanh": math.tanh, "sqrt": math.sqrt, "abs": abs,
    "exp": math.exp, "log": math.log, "log10": math.log10, "min": min, "max": max, "pow": math.pow,
    "floor": math.floor, "ceil": math.ceil, "round": round, "hypot": math.hypot,
    "sign": lambda v: (v > 0) - (v < 0), "clamp": lambda v, lo, hi: min(max(v, lo), hi),
    "if": lambda c, a, b: a if c else b,
}
_CONSTS = {"pi": math.pi, "PI": math.pi, "tau": math.tau, "TAU": math.tau, "e": math.e, "E": math.e,
           "phi": (1 + 5 ** 0.5) / 2, "PHI": (1 + 5 ** 0.5) / 2}


def evaluate(expr: Any, env: Dict[str, float]) -> float:
    """Evaluates an expression that already passed simspec._check_expr (same grammar as src/lib/expr.js)."""
    if isinstance(expr, (int, float)) and not isinstance(expr, bool):
        return float(expr)
    tree = ast.parse(re.sub(r"\bif\s*\(", "if_(", str(expr).replace("**", "^")), mode="eval")

    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant):
            return float(n.value)
        if isinstance(n, ast.Name):
            return env[n.id] if n.id in env else _CONSTS[n.id]
        if isinstance(n, ast.UnaryOp):
            v = ev(n.operand)
            return -v if isinstance(n.op, ast.USub) else v
        if isinstance(n, ast.BinOp):
            a, b = ev(n.left), ev(n.right)
            op = type(n.op)
            if op is ast.Add: return a + b
            if op is ast.Sub: return a - b
            if op is ast.Mult: return a * b
            if op is ast.Div: return a / b if b else math.nan
            if op is ast.Mod: return math.fmod(a, b) if b else math.nan
            return math.pow(a, b)  # ^ is power in the shared grammar; a complex result raises ValueError
        if isinstance(n, ast.Compare):
            left = ev(n.left)
            for op, c in zip(n.ops, n.comparators):
                right = ev(c)
                ok = {ast.Lt: left < right, ast.LtE: left <= right, ast.Gt: left > right,
                      ast.GtE: left >= right, ast.Eq: left == right, ast.NotEq: left != right}[type(op)]
                if not ok:
                    return 0.0
                left = right
            return 1.0
        if isinstance(n, ast.Call):
            name = n.func.id if n.func.id != "if_" else "if"
            return float(_FUNCS[name](*[ev(a) for a in n.args]))
        raise ValueError("unsupported expression")

    try:
        v = float(ev(tree))
        return v if math.isfinite(v) else math.nan
    except (ValueError, ZeroDivisionError, OverflowError, TypeError, KeyError):
        return math.nan


def solve(spec: Dict[str, Any], values: Dict[str, float]) -> Dict[str, Any]:
    """Continuity + Bernoulli at every node for one set of slider values. Mirrors FlowSim.jsx solve()."""
    env = dict(values)
    rho = evaluate(spec["fluid"]["rho"], env)
    g = evaluate(spec["fluid"]["g"], env)
    p_atm = P_ATM if spec["pressure"] == "absolute" else 0.0
    nodes = []
    for n in spec["pipe"]:
        nodes.append({"x": evaluate(n["x"], env), "y": evaluate(n["y"], env), "d": evaluate(n["d"], env)})
    for n in nodes:
        n["A"] = math.pi * n["d"] ** 2 / 4 if n["d"] > 0 else math.nan
    drive = spec["drive"]
    out: Dict[str, Any] = {"rho": rho, "g": g, "patm": p_atm, "nodes": nodes}
    if drive["type"] == "tank":
        level = evaluate(drive["level"], env)
        last = nodes[-1]
        head = level - last["y"]
        v_out = math.sqrt(2 * g * head) if head > 0 else 0.0
        q = v_out * last["A"]
        ref = {"P": p_atm, "v": 0.0, "y": level}
        out["level"] = level
    else:
        if "Q" in drive:
            q = evaluate(drive["Q"], env)
        else:
            q = evaluate(drive["v"], env) * nodes[0]["A"]
        for n in nodes:
            n["v"] = q / n["A"] if n["A"] else math.nan
        if "P" in drive:
            ref = {"P": evaluate(drive["P"], env), "v": nodes[0]["v"], "y": nodes[0]["y"]}
        else:  # the far end is open: the water leaves at atmospheric pressure
            ref = {"P": p_atm, "v": nodes[-1]["v"], "y": nodes[-1]["y"]}
    for n in nodes:
        n["v"] = q / n["A"] if n["A"] else math.nan
        n["P"] = ref["P"] + 0.5 * rho * (ref["v"] ** 2 - n["v"] ** 2) + rho * g * (ref["y"] - n["y"])
    out["Q"] = q
    out["ref"] = ref
    return out


def _check(expr: Any, names: set, where: str, errors: List[str]):
    import simspec  # imported here: simspec imports this module for its guide
    simspec._check_expr(expr, names, where, errors)


def validate_flow(spec: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    import simspec
    errors: List[str] = []
    params = simspec._clean_params(spec.get("params"), errors)
    names = {p["name"] for p in params}
    clean: Dict[str, Any] = {
        "version": 1, "kind": "flow",
        "title": str(spec.get("title") or "Flow in a pipe")[:100],
        "description": str(spec.get("description") or "")[:600],
        "params": params,
        "pressure": "gauge" if spec.get("pressure") == "gauge" else "absolute",
    }
    fluid = spec.get("fluid") if isinstance(spec.get("fluid"), dict) else {}
    clean["fluid"] = {"name": str(fluid.get("name") or "water")[:30], "rho": fluid.get("rho", 1000), "g": fluid.get("g", 9.8)}
    _check(clean["fluid"]["rho"], names, "fluid.rho", errors)
    _check(clean["fluid"]["g"], names, "fluid.g", errors)

    drive = spec.get("drive") if isinstance(spec.get("drive"), dict) else {}
    dtype = drive.get("type") or ("tank" if "level" in drive else "pump")
    if dtype not in ("pump", "tank", "supply"):
        errors.append("drive.type must be 'pump', 'supply' or 'tank'")
        dtype = "pump"
    cd: Dict[str, Any] = {"type": dtype, "label": str(drive.get("label") or {"pump": "Pump", "tank": "Tank", "supply": "Supply"}[dtype])[:24]}
    if dtype == "tank":
        if "level" not in drive:
            errors.append("drive.level (height of the tank's water surface, m) is required for a tank")
        else:
            _check(drive["level"], names, "drive.level", errors)
            cd["level"] = drive["level"]
    else:
        if ("Q" in drive) == ("v" in drive):
            errors.append("drive needs exactly one of Q (volume flow rate, m^3/s) or v (speed at the first pipe point, m/s)")
        for k in ("Q", "v", "P"):
            if k in drive:
                _check(drive[k], names, f"drive.{k}", errors)
                cd[k] = drive[k]
    clean["drive"] = cd

    raw_pipe = spec.get("pipe") if isinstance(spec.get("pipe"), list) else []
    if not 2 <= len(raw_pipe) <= MAX_NODES:
        errors.append(f"pipe must list 2 to {MAX_NODES} points along the pipe, in flow order")
    pipe = []
    last_d: Any = None
    for i, n in enumerate(raw_pipe[:MAX_NODES]):
        if not isinstance(n, dict):
            errors.append(f"pipe[{i}] must be an object")
            continue
        node: Dict[str, Any] = {}
        for k in ("x", "y"):
            if k not in n:
                errors.append(f"pipe[{i}].{k} is required (m)")
            else:
                _check(n[k], names, f"pipe[{i}].{k}", errors)
            node[k] = n.get(k, 0)
        d = n.get("d", last_d)
        if d is None:
            errors.append(f"pipe[{i}].d (inside diameter, m) is required on the first point")
            d = 0.02
        else:
            _check(d, names, f"pipe[{i}].d", errors)
        node["d"] = last_d = d
        if n.get("label") not in (None, ""):
            node["label"] = str(n["label"])[:8]
        if n.get("name"):
            node["name"] = str(n["name"])[:40]
        pipe.append(node)
    clean["pipe"] = pipe
    clean["outlet"] = "open" if spec.get("outlet", "open" if dtype == "tank" else "pipe") == "open" else "pipe"
    if dtype == "tank":
        clean["outlet"] = "open"

    scenery = []
    for i, s in enumerate((spec.get("scenery") or [])[:MAX_SCENERY]):
        if not isinstance(s, dict) or s.get("type") not in SCENERY_TYPES:
            errors.append(f"scenery[{i}].type must be one of {', '.join(sorted(SCENERY_TYPES))}")
            continue
        cs: Dict[str, Any] = {"type": s["type"], "label": str(s.get("label") or "")[:24]}
        for k in ("x", "y", "width", "height"):
            if k in s:
                _check(s[k], names, f"scenery[{i}].{k}", errors)
                cs[k] = s[k]
        scenery.append(cs)
    clean["scenery"] = scenery

    if errors:
        return clean, errors
    # physics check at the default slider values: the picture a student first sees must be possible
    values = {p["name"]: p["value"] for p in params}
    sol = solve(clean, values)
    if not (sol["rho"] > 0 and sol["g"] >= 0):
        errors.append("fluid.rho must be positive and fluid.g zero or positive at the default slider values")
    for i, n in enumerate(sol["nodes"]):
        if not all(math.isfinite(n[k]) for k in ("x", "y", "d")):
            errors.append(f"pipe[{i}]: x, y or d is not a number at the default slider values")
        elif not 0 < n["d"] <= 5:
            errors.append(f"pipe[{i}].d = {n['d']:.4g} m: an inside diameter must be between 0 and 5 m (write cm as e.g. 0.03)")
    if errors:
        return clean, errors
    if not (math.isfinite(sol["Q"]) and sol["Q"] > 0):
        errors.append("no flow at the default slider values (Q must be positive; for a tank the water surface must be above the outlet)")
    xs = [n["x"] for n in sol["nodes"]]
    ys = [n["y"] for n in sol["nodes"]]
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    if span <= 0:
        errors.append("the pipe points all sit at one spot; give them different x/y positions in metres")
    floor_p = 0.0 if clean["pressure"] == "absolute" else -P_ATM
    for i, n in enumerate(sol["nodes"]):
        if math.isfinite(n["P"]) and n["P"] < floor_p:
            errors.append(f"pipe[{i}]: absolute pressure would be negative ({(n['P'] - floor_p) / 1000:.1f} kPa) at the default "
                          "settings; raise the supply pressure, lower that point or slow the flow")
            break
    return clean, errors


FLOW_GUIDE = """
kind "flow": a pipe, hose, nozzle, Venturi tube or draining tank drawn as the real apparatus (side view, y up,
metres), with water moving through it at the local speed, a pressure gauge and a speed arrow at each labelled
point, and the Bernoulli terms P, 1/2 rho v^2 and rho g y for every point. USE THIS for every fluid-flow topic
(Bernoulli, continuity A1 v1 = A2 v2, Venturi meters, nozzles, hoses, pumps lifting water, Torricelli's law,
siphons). Steady, frictionless, incompressible flow; the app computes v = Q/A and P from Bernoulli.
{"kind":"flow","title":"Sump pump lifting water over a wall","description":"what to drag and what to notice",
 "params":[{"name":"Q","label":"Flow rate","min":0.1,"max":2,"value":0.75,"step":0.05,"unit":"L/s"},
           {"name":"P0","label":"Pump output pressure","min":150,"max":400,"value":300,"step":5,"unit":"kPa"},
           {"name":"h1","label":"Rise to the wall top","min":0.5,"max":5,"value":2.5,"step":0.1,"unit":"m"},
           {"name":"d2","label":"Hose diameter after the wall","min":1,"max":8,"value":4,"step":0.1,"unit":"cm"}],
 "fluid":{"name":"water","rho":"1000","g":"9.8"},
 "pressure":"absolute",
 "drive":{"type":"pump","label":"Pump","Q":"Q/1000","P":"P0*1000"},
 "pipe":[{"x":0,"y":0,"d":0.03,"label":"0","name":"pump outlet"},
         {"x":1.2,"y":"h1","label":"1","name":"top of the wall"},
         {"x":1.8,"y":"h1"},
         {"x":2.6,"y":"h1-0.5","d":"d2/100","label":"2","name":"past the wall"}],
 "scenery":[{"type":"wall","x":1.4,"width":0.2,"height":"h1-0.1","label":"foundation wall"},{"type":"ground"}],
 "outlet":"pipe"}
Fields:
- pipe: 2-16 points in flow order. x, y in m (y = height above the ground); d = inside diameter in m, carried
  forward when omitted. The diameter changes gradually between points: for a sudden step put two points close
  together. Give a short label ("1", "2", "A") to every point the lesson talks about; only labelled points get a
  gauge, an arrow and an energy bar. name is a few words for the table.
- drive.type "pump" (a pump box at the first point) or "supply" (a pipe from off-screen): give Q (m^3/s) or v
  (m/s at the first point), plus P (pressure at the first point, Pa). Omit P when the far end is open to the air
  ("outlet":"open"): the water then leaves at atmospheric pressure and the app works back from there.
- drive.type "tank": "level" = height of the water surface (m); the last point is an open outlet and the speed
  there follows Torricelli, v = sqrt(2 g (level - y_out)). Put the first pipe point at the tank's bottom.
- pressure "absolute" (default: P includes the 101.3 kPa of the air; open ends are at 101325 Pa) or "gauge".
- scenery (optional, drawn only): wall (x, width, height, label), box (x, y, width, height, label), ground.
- Sliders hold the givens of the problem in the units the problem uses; convert in the expressions (L/s -> /1000,
  kPa -> *1000, cm -> /100). Default values must give a physical picture: positive flow and no negative absolute
  pressure anywhere (the validator checks this).
"""

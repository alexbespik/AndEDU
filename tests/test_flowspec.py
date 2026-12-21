import json
import unittest

import flowspec
import simspec


def guide_example():
    txt = flowspec.FLOW_GUIDE
    return json.loads(txt[txt.index('{"kind"'):txt.index("\nFields:")])


class FlowSpecTests(unittest.TestCase):
    def test_guide_example_matches_the_worked_sump_pump_answer(self):
        clean, errors = simspec.validate_spec(guide_example())
        self.assertEqual(errors, [])
        sol = flowspec.solve(clean, {p["name"]: p["value"] for p in clean["params"]})
        p1, p2 = sol["nodes"][1]["P"], sol["nodes"][3]["P"]
        self.assertAlmostEqual(p1, 2.755e5, delta=50)        # 3e5 - 1000*9.8*2.5
        self.assertAlmostEqual(p2 / 1e5, 2.81, delta=0.005)  # textbook answer for part (b)

    def test_tank_uses_torricelli(self):
        spec = {"kind": "flow", "drive": {"type": "tank", "level": 3},
                "pipe": [{"x": 0, "y": 0, "d": 0.05}, {"x": 2, "y": 1, "d": 0.02, "label": "out"}]}
        clean, errors = simspec.validate_spec(spec)
        self.assertEqual(errors, [])
        v = flowspec.solve(clean, {})["nodes"][-1]["v"]
        self.assertAlmostEqual(v, (2 * 9.8 * 2) ** 0.5, places=6)

    def test_open_outlet_without_supply_pressure_works_back_from_the_air(self):
        spec = {"kind": "flow", "outlet": "open", "drive": {"type": "supply", "v": 2},
                "pipe": [{"x": 0, "y": 0, "d": 0.04}, {"x": 1, "y": 0, "d": 0.02, "label": "2"}]}
        clean, errors = simspec.validate_spec(spec)
        self.assertEqual(errors, [])
        nodes = flowspec.solve(clean, {})["nodes"]
        self.assertAlmostEqual(nodes[-1]["P"], flowspec.P_ATM)
        self.assertAlmostEqual(nodes[0]["P"] - flowspec.P_ATM, 0.5 * 1000 * (8 ** 2 - 2 ** 2))

    def test_rejects_unphysical_defaults(self):
        lifted = {"kind": "flow", "drive": {"type": "pump", "Q": 0.001, "P": 101325},
                  "pipe": [{"x": 0, "y": 0, "d": 0.03}, {"x": 1, "y": 20}]}
        self.assertTrue(any("negative" in e for e in simspec.validate_spec(lifted)[1]))
        cm = {"kind": "flow", "drive": {"type": "pump", "Q": 0.001, "P": 2e5},
              "pipe": [{"x": 0, "y": 0, "d": 30}, {"x": 1, "y": 0}]}
        self.assertTrue(any("diameter" in e for e in simspec.validate_spec(cm)[1]))
        dry = {"kind": "flow", "drive": {"type": "tank", "level": 0.5},
               "pipe": [{"x": 0, "y": 0, "d": 0.03}, {"x": 1, "y": 1}]}
        self.assertTrue(any("no flow" in e for e in simspec.validate_spec(dry)[1]))

    def test_needs_exactly_one_flow_quantity_and_safe_expressions(self):
        both = {"kind": "flow", "drive": {"Q": 1, "v": 1}, "pipe": [{"x": 0, "y": 0, "d": 0.1}, {"x": 1, "y": 0}]}
        self.assertTrue(simspec.validate_spec(both)[1])
        evil = {"kind": "flow", "drive": {"Q": "__import__('os')"}, "pipe": [{"x": 0, "y": 0, "d": 0.1}, {"x": 1, "y": 0}]}
        self.assertTrue(simspec.validate_spec(evil)[1])

    def test_physics_topics_do_not_get_a_graph(self):
        import server
        graph = {"kind": "graph"}
        self.assertTrue(server._sim_kind_errors(graph, "Bernoulli's equation for a garden hose"))
        self.assertTrue(server._sim_kind_errors(graph, "A pendulum swings"))
        self.assertEqual(server._sim_kind_errors(graph, "The normal distribution"), [])
        self.assertEqual(server._sim_kind_errors({"kind": "flow"}, "Bernoulli"), [])


if __name__ == "__main__":
    unittest.main()

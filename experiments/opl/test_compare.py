import unittest
from compare import compare_routes, route_rows


class Compare(unittest.TestCase):
    def test_ecmp_and_subtype(self):
        view = {
            "sha256": "a" * 64,
            "clock": {"stable": True},
            "profile": "mapped",
            "routes": [
                {
                    "device": "pt1",
                    "routes": [
                        {"code": "O", "destination": "0.0.0.0/0", "via": "192.0.2.1"},
                        {
                            "code": "O",
                            "destination": "203.0.113.0/24",
                            "via": "192.0.2.1",
                        },
                    ],
                }
            ],
        }
        cli = "O*E2 0.0.0.0/0 via 192.0.2.1\nO 203.0.113.0/24 via 192.0.2.1\nO 203.0.113.0/24 via 192.0.2.2"
        stats = compare_routes(view, "a" * 64, "pt1", cli)
        self.assertEqual(stats["prefixAndFamily"]["matched"], 2)
        self.assertEqual(stats["prefixFamilyNextHop"]["missing"], 1)
        self.assertEqual(stats["includingSubtype"]["matched"], 1)
        with self.assertRaises(ValueError):
            compare_routes(view, "b" * 64, "pt1", cli)

    def test_empty_cannot_pass(self):
        with self.assertRaises(ValueError):
            route_rows("Gateway of last resort is not set")
        with self.assertRaises(ValueError):
            route_rows("O 203.0.113.0/24")

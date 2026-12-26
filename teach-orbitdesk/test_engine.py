"""Physics checks use an independent two-body solution and a reversibility test."""
import base64
import json
import os
import unittest

import numpy as np

import engine


class OrbitTest(unittest.TestCase):
    def test_two_body_force_and_potential(self):
        x = np.array([[-1, 1], [0, 0], [0, 0]], dtype=np.float32)
        eps = .125
        force = engine.cpu_force(x, eps)
        expected = 1 / (4 + eps**2)**1.5
        np.testing.assert_allclose(force[0], [expected, -expected], rtol=2e-6)
        np.testing.assert_allclose(force[1:3], 0)
        np.testing.assert_allclose(force[3], -.5 / np.sqrt(4 + eps**2), rtol=2e-6)

    def test_softened_coincident_particles(self):
        force = engine.cpu_force(np.zeros((3, 3), np.float32), .1)
        np.testing.assert_allclose(force[:3], 0)
        np.testing.assert_allclose(force[3], -20 / 3)

    def test_reversible_and_centered(self):
        for scene in engine.SCENES:
            p, v = engine.initial_state(256, scene, .8)
            origin = p.copy()
            velocity = v.copy()
            compute = lambda x: engine.cpu_force(x, .08)
            np.testing.assert_allclose(compute(p)[:3].mean(axis=1), 0, atol=1e-6)
            for dt in (.01, -.01):
                engine.integrate(p, v, compute(p), compute, 4, dt)
            np.testing.assert_allclose(origin, p, atol=1e-6)
            np.testing.assert_allclose(velocity, v, atol=1e-6)

    def test_timeline_and_quantization(self):
        r = engine.run({"count":256,"steps":192,"dt":.01}, "cpu")
        self.assertIsNone(r["gpuMs"])
        self.assertEqual(r["directedPairs"], 256 * 255)
        self.assertEqual([f["step"] for f in r["frames"]], list(range(0, 193, 2)))
        first = r["frames"][0]
        p, _ = engine.initial_state(256, "merger", .86)
        values = np.frombuffer(base64.b64decode(first["positions"]), dtype="<i2")
        np.testing.assert_allclose(values * first["scale"], p.flatten(), atol=first["scale"])
        self.assertLess(abs(r["frames"][-1]["energy"] - first["energy"]), .001)
        json.dumps(r, allow_nan=False)

    def test_invalid_parameters(self):
        for bad in ({"count":257}, {"count":4096}, {"steps":0}, {"scene":"other"},
                    {"spin":-1}, {"dt":float("nan")}, {"epsilon":False}, {"extra":1}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                engine.run(bad, "cpu")

    @unittest.skipUnless(os.environ.get("DESK_TEST_CUDA") == "1", "requires CUDA")
    def test_cuda(self):
        r = engine.run({"count":1024, "steps":48}, "cuda")
        self.assertLess(r["relativeError"], 1e-4)
        self.assertGreater(r["gpuMs"], 0)
        cpu = engine.run({"count":1024, "steps":48}, "cpu")
        np.testing.assert_allclose([f["energy"] for f in r["frames"]],
                                   [f["energy"] for f in cpu["frames"]], atol=2e-5)


if __name__ == "__main__":
    unittest.main()

"""Numerical checks for top-1 and image similarity."""
import json
import os
import unittest
from unittest.mock import patch

import numpy as np

import engine


class VectorTest(unittest.TestCase):
    def test_noise_and_ground_truth(self):
        db, q, ids = engine.examples(128, 8, 0)
        np.testing.assert_allclose(np.linalg.norm(db, axis=1), 1, rtol=1e-6)
        np.testing.assert_allclose(db[ids], q, rtol=1e-6)
        noisy_db, noisy, noisy_ids = engine.examples(128, 8, .35)
        np.testing.assert_array_equal(ids, noisy_ids)
        np.testing.assert_array_equal(db, noisy_db)
        self.assertFalse(np.allclose(q, noisy))

    def test_batch_diagnostics(self):
        r = engine.run(dict(rows=10000, noise=0, batch=16), "cpu")
        self.assertEqual(r["databaseBytes"], 10000 * 512 * 4)
        self.assertEqual(r["hits"], 16)
        self.assertIsNone(r["continuous"])
        self.assertEqual(r["results"][0]["cpuIds"], r["source"][:1])
        self.assertEqual(r["results"][1]["cpuIds"], r["source"])
        self.assertIsNone(r["uploadMs"])
        self.assertIsNone(r["results"][0]["gpuMs"])
        json.dumps(r, allow_nan=False)

    def test_sustained_counts_only_completed_batches(self):
        ids = np.arange(8)
        with patch.object(engine, "perf_counter_ns", side_effect=[0, 2_000_000_000, 4_100_000_000]):
            data = engine.sustained(lambda: ids, ids)
        self.assertEqual(data["iterations"], 2)
        self.assertEqual(data["queries"], 16)
        self.assertAlmostEqual(data["qps"], 16 / 4.1)

    def test_no_duplicate_batch(self):
        r = engine.run(dict(rows=10000, batch=1), "cpu")
        self.assertEqual(len(r["results"]), 1)

    def test_cosine_and_validation(self):
        a, b = np.eye(2,512)
        r = engine.run(dict(action="match", vectors=np.array([a, a*2, b, -a]).tolist()), "cpu")
        self.assertEqual(r["scores"], [1, 0, -1])
        for bad in ({"rows":10000000}, {"noise":float("nan")}, {"noise":-.1}, {"batch":True},
                    {"action":"match","vectors":[[0]*512]*2}, {"action":"match","vectors":[[1]*513]*2},
                    {"action":"bad"}, {"action":"match","vectors":[[True]*512]*2}, {"n":256}, {"continuous":1}):
            with self.subTest(bad=bad.keys()), self.assertRaises(ValueError):
                engine.run(bad, "cpu")

    @unittest.skipUnless(os.environ.get("DESK_TEST_CUDA") == "1", "requires CUDA")
    def test_cuda_search_and_padding(self):
        r = engine.run(dict(rows=10000, batch=32, noise=.3), "cuda")
        self.assertEqual(r["results"][-1]["agree"],32)
        self.assertGreater(r["allocatedBytes"], r["databaseBytes"])
        self.assertGreater(r["uploadMs"],0)
        r = engine.run(dict(action="match", vectors=[[1]*512,[-1]*512]),"cuda")
        self.assertEqual(len(r["scores"]),1)
        self.assertAlmostEqual(r["scores"][0],-1,places=5)
        self.assertLess(r["maxError"],1e-5)


if __name__ == "__main__":
    unittest.main()

import os
import unittest
import numpy as np

from accelerator import Cuda, DeviceError
from engine import run


class TestCompute(unittest.TestCase):
    def test_cpu_reference(self):
        for steps in (1, 32, 128):
            result = run({"size": 262144, "steps": steps}, "cpu")
            self.assertLess(result["maxError"], 1e-5)
            self.assertEqual(result["bytes"], 2097152)
            self.assertGreater(result["cpuMs"], 0)
            self.assertIsNone(result["gpuMs"])
            self.assertNotIn("iterations", result)

    def test_limits(self):
        for params in ({"seconds": 3600}, {"size": -1}, {"code": "x"}, {"steps": True},
                       {"seconds": 1.2}, {"size": [1]}, {"steps": 129}):
            with self.subTest(params=params), self.assertRaises(ValueError):
                run(params, "cpu")

    @unittest.skipUnless(os.getenv("DESK_TEST_CUDA") == "1", "requires CUDA")
    def test_cuda(self):
        for steps in (1, 32, 128):
            test = run({"steps": steps}, "cuda")
            self.assertLess(test["maxError"], 1e-5)
            self.assertGreater(test["residentMs"], 0)
            self.assertGreater(test["gpuMs"], 0)

    @unittest.skipUnless(os.getenv("DESK_TEST_CUDA") == "1", "requires CUDA")
    def test_bounds(self):
        with Cuda() as gpu:
            p = gpu.alloc(8)
            a = np.zeros(3, np.float32)
            for fn, args in [(gpu.alloc, (4 * 1024**3,)), (gpu.upload, (p, a)), (gpu.download, (a, p)),
                             (gpu.upload, (p, a[::2]))]:
                with self.assertRaises(DeviceError):
                    fn(*args)

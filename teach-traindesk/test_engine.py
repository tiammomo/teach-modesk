import json
import os
import unittest
from unittest.mock import patch

import numpy as np

import engine
from matmul import multiplier


class TrainTest(unittest.TestCase):
    def test_data_and_training(self):
        r = engine.run({}, 'cpu')
        self.assertEqual(np.array(r['matrix']).sum(axis=1).tolist(), [32]*4)
        self.assertEqual(r['trainSize'], 512)
        self.assertEqual(r['trainable'], r['params'])
        self.assertEqual(len(r['history']), 13)
        self.assertLess(r['history'][-1]['loss'], r['history'][0]['loss'])
        self.assertGreater(r['history'][-1]['accuracy'], 0.74)
        self.assertEqual(len(r['test']), 128)
        self.assertEqual(len(r['checkpoint']['weights'][0]), 145)
        json.dumps(r, allow_nan=False)

    def test_emitted_history_tracks_real_epochs(self):
        snapshots = []

        def capture(history, epochs):
            snapshots.append((history.copy(), epochs))

        with patch.object(engine, 'progress', side_effect=capture):
            result = engine.run({'epochs': 4}, 'cpu')
        self.assertEqual(len(snapshots), 5)
        for i, (history, epochs) in enumerate(snapshots):
            self.assertEqual(epochs, 4)
            self.assertEqual(history, result['history'][:i+1])

    def test_frozen_adapter(self):
        x, y = engine.dataset(11, 16, 0.2, 2)
        rng = np.random.default_rng(22)
        initial = [rng.normal(0, 0.1, size=shape).astype(np.float32)
                   for shape in [(145, 16), (17, 4)]]
        old = [w.copy() for w in initial]
        model, (a, b) = engine.fit(engine.bias(x), y, initial, np.matmul,
                                   epochs=4, batch=16, rate=0.01, seed=12, rank=2)
        np.testing.assert_array_equal(initial[0], old[0])
        np.testing.assert_array_equal(model[1], old[1])
        np.testing.assert_allclose(model[0], old[0]+a@b)
        self.assertTrue(np.any(b != 0))
        result = engine.run({'method': 'lora'}, 'cpu')
        self.assertEqual(result['trainable'], 4 * (145 + 32))
        self.assertLess(result['trainable'], result['params'])
        self.assertLess(result['history'][-1]['loss'], result['history'][0]['loss'])

    def test_custom_data_cannot_change_test_images(self):
        pix = [0] * 144
        r = engine.run({'extra': [{'pixels': pix, 'label': 2}]}, 'cpu')
        self.assertEqual(r['trainSize'], 513)
        images = [x['pixels'] for x in r['test']]
        self.assertEqual(images, [x['pixels'] for x in engine.run({}, 'cpu')['test']])

    def test_validation(self):
        row = {'pixels': [255]*144, 'label': 1}
        for options in [{'noise':float('nan')}, {'width':8192}, {'epochs':8.4},
                        {'rate':0}, {'method':'other'}, {'extra':[row]*65},
                        {'extra':[dict(row,label=True)]}, {'extra':[dict(row,pixels=[256]*144)]},
                        {'extra':[dict(row,pixels=[0]*143)]}, {'unexpected':1}]:
            with self.subTest(keys=options.keys()), self.assertRaises(ValueError):
                engine.run(options, 'cpu')

    @unittest.skipUnless(os.getenv('DESK_TEST_CUDA') == '1', 'requires CUDA')
    def test_gpu_matrix_shapes_and_adapter(self):
        rng = np.random.default_rng(10)
        with multiplier('cuda') as mm:
            for m, n, k in [(1, 4, 33), (7, 2, 145), (32, 127, 32)]:
                a = rng.standard_normal((k, m), dtype=np.float32).T
                b = rng.standard_normal((k, n), dtype=np.float32)
                np.testing.assert_allclose(mm(a, b), a@b, rtol=1e-5, atol=1e-5)
        for method in ('lora', 'full'):
            r = engine.run({'method':method}, 'cuda')
            self.assertLess(r['history'][-1]['loss'], r['history'][0]['loss'])
            self.assertGreater(r['history'][-1]['accuracy'], 0.65)


if __name__ == '__main__':
    unittest.main()

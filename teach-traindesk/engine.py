"""Deterministic synthetic glyph classification and first-layer LoRA adaptation."""
from time import perf_counter

import numpy as np

from accelerator import progress
from matmul import multiplier

SIDE = 12
PIXELS = SIDE * SIDE
CLASSES = 4
DEFAULTS = {
    'method': 'full', 'noise': 0.28, 'samples': 512, 'width': 32,
    'rate': 0.01, 'batch': 64, 'epochs': 12, 'rank': 4,
}
CHOICES = {
    'method': ('full', 'lora'), 'noise': (0.12, 0.28, 0.45, 0.65),
    'samples': (256, 512, 1024), 'width': (16, 32, 64, 128),
    'rate': (0.001, 0.003, 0.01, 0.03), 'batch': (32, 64, 128),
    'epochs': (4, 8, 12, 24), 'rank': (2, 4, 8),
}


def parse(params):
    if not isinstance(params, dict) or set(params) - set(DEFAULTS) - {'extra'}:
        raise ValueError('请检查训练参数。')
    config = {**DEFAULTS, **params}
    for key, options in CHOICES.items():
        if type(config[key]) not in (str, int, float) or config[key] not in options:
            raise ValueError(f'不支持该参数值 · {key}')
        config[key] = options[options.index(config[key])]
    extra = config.pop('extra', [])
    if not isinstance(extra, list) or len(extra) > 64:
        raise ValueError('最多可补充 64 张样本。')
    for row in extra:
        if (not isinstance(row, dict) or set(row) != {'label', 'pixels'}
                or type(row['label']) is not int or row['label'] not in range(CLASSES)
                or not isinstance(row['pixels'], list) or len(row['pixels']) != PIXELS
                or any(type(x) is not int or not 0 <= x <= 255 for x in row['pixels'])):
            raise ValueError('请检查样本标签与 12 × 12 灰度数据。')
    return config, extra


def dataset(seed, count, noise, shift):
    """Balanced classes, fixed disjoint random streams for pretrain/train/test."""
    rng = np.random.default_rng(seed)
    x, y = np.meshgrid(np.arange(SIDE), np.arange(SIDE))
    cx, cy = rng.integers(-shift, shift+1, size=(2, count, 1, 1))
    x, y = x - 5.5 - cx, y - 5.5 - cy
    r = rng.choice([2.5, 3.5], size=(count, 1, 1))
    labels = np.arange(count) % CLASSES
    img = np.select(
        [labels[:, None, None] == j for j in range(3)],
        [np.minimum(abs(x), abs(y)) <= 0.5,
         abs(abs(x) - abs(y)) <= 0.1,
         abs(np.sqrt(x*x + y*y) - r) <= 0.68],
        np.maximum(abs(x), abs(y)) == r,
    )
    gray = np.clip(img + noise * rng.standard_normal(img.shape), 0, 1)
    return gray.astype(np.float32).reshape(count, PIXELS), labels


def bias(x):
    return np.column_stack((x, np.ones(len(x), np.float32)))


def forward(x, weights, mm):
    w, v = weights
    hidden = np.tanh(mm(x, w))
    scores = mm(bias(hidden), v)
    prob = np.exp(scores - scores.max(axis=1, keepdims=True))
    return hidden, prob / prob.sum(axis=1, keepdims=True)


def fit(x, labels, base, mm, *, epochs, batch, rate, seed, rank=0, record=None):
    """Adam updates. In adapter mode only A and B have optimizer state."""
    rng = np.random.default_rng(seed)
    w0, v0 = base
    if rank:
        a = rng.normal(0, 0.08, (w0.shape[0], rank)).astype(np.float32)
        b = np.zeros((rank, w0.shape[1]), np.float32)
        variables = a, b
    else:
        variables = w0.copy(), v0.copy()

    def weights():
        return (w0 + mm(a, b), v0) if rank else variables

    states = [(np.zeros_like(var), np.zeros_like(var)) for var in variables]
    target = np.eye(CLASSES, dtype=np.float32)[labels]
    order = np.random.default_rng(seed + 1)
    step = 0
    for _ in range(epochs):
        perm = order.permutation(len(x))
        for start in range(0, len(x), batch):
            ids = perm[start:start+batch]
            inputs = x[ids]
            model = weights()
            hidden, prob = forward(inputs, model, mm)
            delta = (prob - target[ids]) / len(ids)
            grad_h = mm(delta, model[1][:-1].T) * (1 - hidden**2)
            if rank:
                grads = mm(inputs.T, mm(grad_h, b.T)), mm(mm(inputs, a).T, grad_h)
            else:
                grads = mm(inputs.T, grad_h), mm(bias(hidden).T, delta)
            step += 1
            for param, grad, (m, v) in zip(variables, grads, states):
                m[:] = 0.9 * m + 0.1 * grad
                v[:] = 0.999 * v + 0.001 * grad**2
                param -= rate * (m / (1 - 0.9**step)) / (np.sqrt(v / (1 - 0.999**step)) + 1e-8)
        if record:
            record(weights())
    return weights(), variables


def run(params, device):
    config, extra = parse(params)
    width = config['width']
    rng = np.random.default_rng(23)
    initial = [
        rng.normal(0, 1 / np.sqrt(d), (d+1, n)).astype(np.float32)
        for d, n in [(PIXELS, width), (width, CLASSES)]
    ]
    source, source_y = dataset(10, 256, 0.08, 1)
    x, y = dataset(11, config['samples'], config['noise'], 2)
    test, truth = dataset(12, 128, config['noise'], 2)
    if extra:
        x = np.vstack([x, np.asarray([s['pixels'] for s in extra], dtype=np.float32)/255])
        y = np.append(y, [s['label'] for s in extra])
    x, test = bias(x), bias(test)
    history = []
    with multiplier(device) as mm:
        base, _ = fit(bias(source), source_y, initial, mm, epochs=4, batch=64,
                      rate=0.01, seed=113)

        def measure(weights):
            _, probs = forward(x, weights, mm)
            _, test_probs = forward(test, weights, mm)
            history.append({
                'loss': float(-np.log(np.maximum(probs[np.arange(len(y)), y], 1e-9)).mean()),
                'accuracy': float(np.mean(test_probs.argmax(axis=1) == truth)),
            })
            progress(history=history, epochs=config['epochs'])

        measure(base)
        start = perf_counter()
        model, variables = fit(
            x, y, base, mm, epochs=config['epochs'], batch=config['batch'],
            rate=config['rate'], seed=301, record=measure,
            rank=config['rank'] if config['method'] == 'lora' else 0,
        )
        elapsed = (perf_counter() - start) * 1000
        _, probs = forward(test, model, mm)
    predicted = probs.argmax(axis=1)
    matrix = np.zeros((CLASSES, CLASSES), dtype=int)
    np.add.at(matrix, (truth, predicted), 1)
    return {
        'config': config, 'device': device, 'ms': elapsed, 'history': history,
        'trainSize': len(y), 'testSize': len(truth), 'matrix': matrix.tolist(),
        'params': sum(w.size for w in model),
        'trainable': sum(w.size for w in variables),
        'checkpoint': {'format': 'glyph-mlp-v1', 'weights': [w.tolist() for w in model]},
        'test': [{'label': int(t), 'predicted': int(p), 'score': float(score[p]),
                  'pixels': np.rint(img[:-1]*255).astype(np.uint8).tolist()}
                 for t, p, score, img in zip(truth, predicted, probs, test)],
    }

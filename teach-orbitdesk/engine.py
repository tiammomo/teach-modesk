"""OrbitDesk. Softened N-body gravity and kick–drift–kick integration."""
import base64
from contextlib import contextmanager
from statistics import median
import struct
from time import perf_counter_ns

import numpy as np

COUNTS = (256, 512, 1024, 2048, 4096, 8192, 16384)
SCENES = ("merger", "disk", "collapse")


def initial_state(count, scene, spin):
    """Equal masses, G = total mass = 1. The initial state is reproducible."""
    rng = np.random.default_rng(9800)
    angle = rng.uniform(0, 2 * np.pi, count)
    r = np.sqrt(rng.uniform(.012, 1, count))
    x, y, z = r * np.cos(angle), r * np.sin(angle), rng.normal(0, .036, count)
    v = spin * np.sqrt(r)
    vx, vy, vz = -v * np.sin(angle), v * np.cos(angle), rng.normal(0, .025, count)
    if scene == "merger":
        side = np.where(np.arange(count) < count // 2, -1., 1.)
        x, y, z = x * .54 + .86 * side, y * .54 + .12 * side, z + .12 * y * side
        vx, vy = vx - .28 * side, vy + .24 * side
    if scene == "collapse":
        z = rng.normal(0, .39, count)
        vx, vy = .18 * vx - .35 * x, .18 * vy - .35 * y
        vz = -.35 * z
    pos = np.array([x, y, z], dtype=np.float32)
    vel = np.array([vx, vy, vz], dtype=np.float32)
    pos -= pos.mean(axis=1, keepdims=True)
    vel -= vel.mean(axis=1, keepdims=True)
    return pos, vel


def cpu_force(pos, epsilon):
    """First three rows are acceleration, the last is potential per unit mass."""
    n = pos.shape[1]
    result = np.empty((4, n), np.float32)
    block = min(256, max(16, 262144 // n))
    for start in range(0, n, block):
        target = slice(start, start + block)
        delta = pos[:, None, :] - pos[:, target, None]
        inv = np.einsum("ijk,ijk->jk", delta, delta)
        inv += np.float32(epsilon**2)
        np.sqrt(inv, out=inv)
        np.reciprocal(inv, out=inv)
        # Self-interaction vanishes in the force, but must be removed in the energy.
        result[3, target] = (1 / epsilon - inv.sum(axis=1)) / n
        weights = inv * inv * inv
        result[:3, target] = np.einsum("ijk,jk->ij", delta, weights) / n
    return result


def literal(x):
    return "0f" + struct.pack(">f", x).hex()


def gravity_kernel(n, epsilon):
    """One target per thread. Positions use three contiguous n-element planes."""
    stride = n * 4
    program = f"""
.version 7.8
.target sm_80
.address_size 64
.visible .entry force(.param .u64 pin,.param .u64 pout){{
    .reg .u64 a,b,c,offset;
    .reg .u32 i,j,k;
    .reg .pred more;
    .reg .f32 x,y,z,r,s,t,v,u,w,ax,ay,az,potential;
    ld.param.u64 a,[pin];
    ld.param.u64 b,[pout];
    mov.u32 i,%ctaid.x;
    mov.u32 k,%tid.x;
    mad.lo.u32 i,i,256,k;
    mul.wide.u32 offset,i,4;
    add.u64 c,a,offset;
    add.u64 b,b,offset;
    ld.global.f32 x,[c];
    ld.global.f32 y,[c+{stride}];
    ld.global.f32 z,[c+{2*stride}];
    mov.f32 ax,0f00000000;
    mov.f32 ay,0f00000000;
    mov.f32 az,0f00000000;
    mov.f32 potential,{literal(1/epsilon)};
    mov.u32 j,0;
    mainloop:
"""
    for k in range(8):
        program += f"""
        ld.global.f32 r,[a+{4*k}];
        ld.global.f32 s,[a+{stride+4*k}];
        ld.global.f32 t,[a+{2*stride+4*k}];
        sub.f32 r,r,x;
        sub.f32 s,s,y;
        sub.f32 t,t,z;
        fma.rn.f32 v,r,r,{literal(epsilon**2)};
        fma.rn.f32 v,s,s,v;
        fma.rn.f32 v,t,t,v;
        rsqrt.approx.f32 v,v;
        sub.f32 potential,potential,v;
        mul.f32 u,v,v;
        mul.f32 w,u,v;
        fma.rn.f32 ax,r,w,ax;
        fma.rn.f32 ay,s,w,ay;
        fma.rn.f32 az,t,w,az;
"""
    return program + f"""
    add.u32 j,j,8;
    add.u64 a,a,32;
    setp.lt.u32 more,j,{n};
    @more bra mainloop;
    mul.f32 ax,ax,{literal(1/n)};
    mul.f32 ay,ay,{literal(1/n)};
    mul.f32 az,az,{literal(1/n)};
    mul.f32 potential,potential,{literal(1/n)};
    st.global.f32 [b],ax;
    st.global.f32 [b+{stride}],ay;
    st.global.f32 [b+{stride*2}],az;
    st.global.f32 [b+{stride*3}],potential;
    ret;
}}
"""


@contextmanager
def solver(device, count, epsilon):
    if device == "cpu":
        yield lambda positions: cpu_force(positions, epsilon)
        return
    from accelerator import Cuda
    with Cuda() as gpu:
        kernel = gpu.kernel(gravity_kernel(count, epsilon), "force")
        src, dst = gpu.alloc(12 * count), gpu.alloc(16 * count)

        def compute(positions):
            result = np.empty((4, count), dtype=np.float32)
            gpu.upload(src, positions)
            gpu.launch(kernel, (count // 256, 1, 1), (256, 1, 1), src, dst)
            gpu.download(result, dst)
            return result
        yield compute


def measure(fn, repeats):
    samples = []
    if repeats > 1:
        fn()
    for _ in range(repeats):
        start = perf_counter_ns()
        out = fn()
        samples.append((perf_counter_ns() - start) / 1e6)
    return median(samples), out


def frame(pos, vel, force, step):
    # Keep every particle. Quantization is ONLY for the visual replay.
    scale = max(float(np.max(np.abs(pos))), 1e-6) / 32767
    packed = np.rint(pos / scale).astype("<i2")
    energy = .5 * (np.mean(np.sum(vel**2, axis=0), dtype=np.float64)
                   + np.mean(force[3], dtype=np.float64))
    return dict(step=step, scale=scale, positions=base64.b64encode(packed.tobytes()).decode("ascii"),
                energy=float(energy), rms=float(np.sqrt(np.mean(np.sum(pos**2, axis=0)))))


def integrate(pos, vel, force, compute, steps, dt):
    """Velocity Verlet, equivalent to a leapfrog with integer-time velocities."""
    snapshots = [frame(pos, vel, force, 0)]
    stride = max(1, steps // 96)
    half = np.float32(dt / 2)
    for step in range(1, steps + 1):
        vel += half * force[:3]
        pos += np.float32(dt) * vel
        force = compute(pos)
        vel += half * force[:3]
        if step % stride == 0:
            snapshots.append(frame(pos, vel, force, step))
    return snapshots


def run(params, device):
    if (not isinstance(params, dict) or set(params) - {"count", "steps", "dt", "spin", "epsilon", "scene"}
            or device not in ("cuda", "cpu")):
        raise ValueError("请选择有效的设备和引力模拟参数")
    count = params.get("count", 1024)
    steps = params.get("steps", 96)
    scene = params.get("scene", "merger")
    dt, spin, epsilon = params.get("dt", .024), params.get("spin", .86), params.get("epsilon", .06)
    if type(count) is not int or count not in COUNTS:
        raise ValueError("请选择列表中的粒子数")
    if device == "cpu" and count > 2048:
        raise ValueError("CPU 模式最多演算 2048 个粒子，请减少粒子数或切换至 CUDA")
    if type(steps) is not int or steps not in (48, 96, 192):
        raise ValueError("积分步数应为 48、96 或 192")
    if scene not in SCENES:
        raise ValueError("请选择双星团、旋转盘或坍缩云")
    for value, low, high, label in ((dt, .005, .05, "时间步长"), (spin, 0, 1.5, "旋转系数"),
                                     (epsilon, .02, .2, "软化长度")):
        if type(value) not in (int, float) or not low <= value <= high:
            raise ValueError(f"{label}应在 {low} 到 {high} 之间")

    pos, vel = initial_state(count, scene, spin)
    cpu_repeats = 3 if count <= 4096 else 1
    cpu_ms, ref = measure(lambda: cpu_force(pos, epsilon), cpu_repeats)
    gpu_ms, relative = None, None
    with solver(device, count, epsilon) as compute:
        initial = ref
        if device == "cuda":
            gpu_ms, initial = measure(lambda: compute(pos), 5)
            relative = float(np.linalg.norm(initial[:3] - ref[:3]) / np.linalg.norm(ref[:3]))
        start = perf_counter_ns()
        frames = integrate(pos, vel, initial, compute, steps, dt)
        elapsed_ms = (perf_counter_ns() - start) / 1e6
    return dict(count=count, steps=steps, dt=dt, spin=spin, epsilon=epsilon, device=device, scene=scene,
                frames=frames, cpuMs=cpu_ms, cpuRepeats=cpu_repeats, gpuMs=gpu_ms,
                relativeError=relative, simulationMs=elapsed_ms, directedPairs=count*(count-1))

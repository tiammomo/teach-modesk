"""Same affine transformation on NumPy (separate operations) and CUDA (FMA)."""
from statistics import median
from time import perf_counter as clock

import numpy as np

SIZES = (262144, 1048576, 4194304)
STEPS = (1, 32, 128)
DURATIONS = (0, 2, 5)


def ptx(steps):
    # Every allowed array length is a multiple of the 256-thread block.
    return """
.version 7.8
.target sm_80
.address_size 64
.visible .entry transform(.param .u64 src,.param .u64 dst){
    .reg .u64 inptr,outptr,off;
    .reg .u32 block,i,j;
    .reg .f32 x;
    ld.param.u64 inptr,[src];
    ld.param.u64 outptr,[dst];
    mov.u32 block,%ctaid.x;
    mov.u32 j,%tid.x;
    mad.lo.u32 i,block,256,j;
    mul.wide.u32 off,i,4;
    add.u64 inptr,inptr,off;
    add.u64 outptr,outptr,off;
    ld.global.f32 x,[inptr];
""" + "    fma.rn.f32 x,x,0f3f7c0000,0f3c000000;\n" * steps + """
    st.global.f32 [outptr],x;
    ret;
}
"""


def measure(fn, repeats):
    fn()
    timings = []
    for _ in range(repeats):
        start = clock()
        fn()
        timings.append(1000*(clock()-start))
    return median(timings)


def run(params, device):
    if (not isinstance(params, dict) or set(params) - {"size", "steps", "seconds"}
            or device not in ("cpu", "cuda")):
        raise ValueError("无效的测试参数。")
    size = params.get("size", SIZES[1])
    steps = params.get("steps", 32)
    seconds = params.get("seconds", 0)
    for value, choices in ((size, SIZES), (steps, STEPS), (seconds, DURATIONS)):
        if type(value) is not int or value not in choices:
            raise ValueError("请选择面板上列出的数组长度、迭代次数和持续时间。")
    x = np.random.default_rng(5070).random(size, dtype=np.float32)
    out = np.empty_like(x)
    alpha, beta = np.float32(63/64), np.float32(1/128)

    def host():
        np.multiply(x, alpha, out=out)
        np.add(out, beta, out=out)
        for _ in range(steps-1):
            np.multiply(out, alpha, out=out)
            np.add(out, beta, out=out)

    cpu_ms = measure(host, 3)
    result = {"size": size, "steps": steps, "device": device, "cpuMs": cpu_ms,
              "seconds": seconds, "bytes": x.nbytes*2, "gpuMs": None, "residentMs": None}

    def sustain(fn):
        if not seconds:
            return
        count = 0
        start = clock()
        while clock() - start < seconds:
            fn()
            count += 1
        elapsed = clock()-start
        result.update(iterations=count, elapsed=elapsed, elementsPerSecond=size*count/elapsed)

    if device == "cuda":
        from accelerator import Cuda
        with Cuda() as gpu:
            a, b = gpu.alloc(x.nbytes), gpu.alloc(out.nbytes)
            fn = gpu.kernel(ptx(steps), "transform")
            received = np.empty_like(x)

            def kernel():
                gpu.launch(fn, (size//256, 1, 1), (256, 1, 1), a, b)
                gpu.sync()

            def full():
                gpu.upload(a, x)
                kernel()
                gpu.download(received, b)

            gpu_ms = measure(full, 9)
            resident_ms = measure(kernel, 15)
            sustain(kernel)
            gpu.download(received, b)
            error = float(np.max(np.abs(received-out)))
            if error > 0.00001 or not np.isfinite(error):
                raise ValueError("CPU 与 CUDA 的计算结果不一致，请重新检测设备。")
            result.update(gpuMs=gpu_ms, residentMs=resident_ms, maxError=error)
    else:
        sustain(host)
        # Compare against the closed form of the recurrence on a sample.
        result["maxError"] = float(np.max(np.abs(
            out[:4096] - (0.5 + (x[:4096].astype(np.float64)-0.5)*(63/64)**steps))))
    return result

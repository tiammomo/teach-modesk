"""VectorDesk – exact, normalized FP32 top-1 retrieval with optional CUDA."""
from ctypes import c_int, c_void_p
from statistics import median
from time import perf_counter_ns

import numpy as np

PTX = ".version 7.8\n.target sm_80\n.address_size 64\n"
DIM = 512
ROWS = (10_000, 100_000, 1_000_000)
BATCHES = (1, 8, 16, 32)


def dot_ptx(rows, batch):
    """Each warp dots one database row with every query, reusing its registers."""
    lines=[f"""
.visible .entry scores(.param .u64 x,.param .u64 q,.param .u64 s){{
.reg .u64 X,Q,S,off;
.reg .u32 tid,row,lane,t;
.reg .f32 a<16>,b<16>,v,w;
.reg .pred p;
ld.param.u64 X,[x];
ld.param.u64 Q,[q];
ld.param.u64 S,[s];
mov.u32 tid,%tid.x;
mov.u32 row,%ctaid.x;
mad.lo.u32 tid,row,256,tid;
and.b32 lane,tid,31;
shr.u32 row,tid,5;
mul.wide.u32 off,row,4;
add.u64 S,S,off;
mul.wide.u32 off,row,2048;
add.u64 X,X,off;
mul.wide.u32 off,lane,4;
add.u64 X,X,off;
add.u64 Q,Q,off;
mov.u32 t,{batch};
"""]
    for i in range(16):
        lines.append(f"ld.global.f32 a{i},[X+{i*128}];")
    lines += ["loop:", "mov.f32 v,0f00000000;"]
    for i in range(16):
        lines.append(f"ld.global.f32 b{i},[Q+{i*128}];")
    for i in range(16):
        lines.append(f"fma.rn.f32 v,a{i},b{i},v;")
    for delta in (16,8,4,2,1):
        lines.append(f"shfl.sync.down.b32 w,v,{delta},31,0xffffffff; add.f32 v,v,w;")
    lines.append("""
setp.eq.u32 p,lane,0;
@p st.global.f32 [S],v;
add.u64 S,S,STRIDE;
add.u64 Q,Q,2048;
sub.u32 t,t,1;
setp.ne.u32 p,t,0;
@p bra loop;
ret;
}
""")
    return "\n".join(lines).replace("S,S,STRIDE;",f"S,S,{rows*4};")

def max_ptx():
    """Run twice, first reducing blocks of 256, then reducing their winners."""
    lines=["""
.visible .entry best(.param .u64 s,.param .u64 src,.param .u32 n,.param .u64 values,.param .u64 ids){
.reg .u64 X,A,V,I,off,r;
.reg .u32 lane,block,batch,dimx,sz,i,end,current,j,k,base;
.reg .f32 v,w;
.reg .pred p,a,b;
ld.param.u64 X,[s];
ld.param.u64 A,[src];
ld.param.u64 V,[values];
ld.param.u64 I,[ids];
ld.param.u32 sz,[n];
mov.u32 lane,%tid.x;
mov.u32 block,%ctaid.x;
mov.u32 batch,%ctaid.y;
mov.u32 dimx,%nctaid.x;
mad.lo.u32 base,block,256,0;
add.u32 i,base,lane;
add.u32 end,base,256;
min.u32 end,end,sz;
setp.ne.u64 a,A,0;
@a mov.u32 end,sz;
mov.f32 v,0fc0000000;
mov.u32 j,0x7fffffff;
mul.lo.u32 current,batch,sz;
loop:
setp.ge.u32 p,i,end;
@p bra done;
add.u32 k,current,i;
mul.wide.u32 off,k,4;
add.u64 r,X,off;
ld.global.f32 w,[r];
mov.u32 k,i;
@a add.u64 r,A,off;
@a ld.global.u32 k,[r];
setp.gt.f32 p,w,v;
@p mov.f32 v,w;
@p mov.u32 j,k;
add.u32 i,i,32;
bra loop;
done:
"""]
    for delta in (16,8,4,2,1):
        lines.append(f"""
shfl.sync.down.b32 w,v,{delta},31,0xffffffff;
shfl.sync.down.b32 k,j,{delta},31,0xffffffff;
setp.gt.f32 p,w,v;
setp.eq.f32 a,w,v;
setp.lt.u32 b,k,j;
and.pred a,a,b;
or.pred p,p,a;
@p mov.f32 v,w;
@p mov.u32 j,k;
""")
    lines.append("""
setp.ne.u32 p,lane,0;
@p ret;
mad.lo.u32 i,batch,dimx,block;
mul.wide.u32 off,i,4;
add.u64 I,I,off;
st.global.u32 [I],j;
setp.ne.u64 p,V,0;
@p add.u64 V,V,off;
@p st.global.f32 [V],v;
ret;
}
""")
    return "\n".join(lines)

def normalize(x):
    lengths = np.linalg.norm(x, axis=1, keepdims=True)
    if not np.all(np.isfinite(lengths) & (lengths > 1e-8)):
        raise ValueError("向量长度必须为有限正数")
    return x / lengths


def examples(rows, batch, noise):
    """Bound the temporary arrays while constructing a million-row corpus."""
    rng = np.random.default_rng(5070)
    database = np.empty((rows, DIM), dtype=np.float32)
    for start in range(0, rows, 16_384):
        chunk = database[start:start+16_384]
        rng.standard_normal(size=chunk.shape, dtype=np.float32, out=chunk)
        chunk /= np.linalg.norm(chunk, axis=1, keepdims=True)
    source = rng.choice(rows, size=batch, replace=False)
    query = database[source] + np.float32(noise) * rng.standard_normal((batch, DIM), dtype=np.float32)
    return database, normalize(query), source


def timed(fn, repeats):
    fn()  # one unmeasured warm-up, outside of any driver compilation
    samples = []
    for _ in range(repeats):
        start = perf_counter_ns()
        found = fn()
        samples.append((perf_counter_ns() - start) / 1e6)
    return median(samples), found


class ResidentSearch:
    """Store the corpus once, reuse working buffers for all batch sizes."""
    def __init__(self, gpu, database, max_batch):
        self.gpu = gpu
        self.rows = len(database)
        # The dot kernel maps 256 threads to eight rows, without a tail branch.
        if self.rows % 8 or database.shape[1] != DIM:
            raise ValueError("向量库需补齐到 8 行的倍数，每行 512 维")
        self.parts = (self.rows + 255) // 256
        sizes = (database.nbytes, max_batch * DIM * 4, self.rows * max_batch * 4,
                 self.parts * max_batch * 4, self.parts * max_batch * 4, max_batch * 4)
        self.data, self.query, self.scores, self.values, self.ids, self.out = map(gpu.alloc, sizes)
        self.allocated = sum(sizes)
        gpu.sync()
        start = perf_counter_ns()
        gpu.upload(self.data, database)
        gpu.sync()
        self.upload_ms = (perf_counter_ns() - start) / 1e6
        self.best = gpu.kernel(PTX + max_ptx(), 'best')

    def request(self, q, all_scores=False):
        b = len(q)
        gpu = self.gpu
        score = gpu.kernel(PTX + dot_ptx(self.rows, b), 'scores')

        def search():
            gpu.upload(self.query, q)
            gpu.launch(score, (self.rows // 8, 1, 1), (256, 1, 1),
                       self.data, self.query, self.scores)
            if all_scores:
                result = np.empty((b, self.rows), np.float32)
                gpu.download(result, self.scores)
            else:
                gpu.launch(self.best, (self.parts, b, 1), (32, 1, 1),
                           self.scores, c_void_p(), c_int(self.rows), self.values, self.ids)
                gpu.launch(self.best, (1, b, 1), (32, 1, 1),
                           self.values, self.ids, c_int(self.parts), c_void_p(), self.out)
                result = np.empty(b, np.int32)
                gpu.download(result, self.out)
            gpu.sync()
            return result
        return search


def sustained(search, expected):
    """Repeat the same complete top-1 request for at least four wall-clock seconds."""
    start = perf_counter_ns()
    iterations, elapsed_ns = 0, 0
    while elapsed_ns < 4_000_000_000:
        last = search()
        iterations += 1
        elapsed_ns = perf_counter_ns() - start
    if not np.array_equal(last, expected):
        raise ValueError("连续检索末批结果与预热后的首位编号不同，请重试")
    seconds = elapsed_ns / 1e9
    queries = iterations * len(expected)
    return dict(iterations=iterations, queries=queries, seconds=seconds, qps=queries/seconds)


def benchmark(rows, batch, noise, device, continuous):
    database, query, source = examples(rows, batch, noise)
    repeats = 3 if rows == ROWS[-1] else 5
    batches = [1] if batch == 1 else [1, batch]
    results = []
    for count in batches:
        q = query[:count]
        ms, ids = timed(lambda: np.argmax(q @ database.T, axis=1), repeats)
        results.append(dict(batch=count, cpuMs=ms, cpuIds=ids.tolist(),
                            cpuQps=count * 1000 / ms, gpuMs=None, gpuQps=None))
    allocation, upload, load = 0, None, None
    if device == "cuda":
        from accelerator import Cuda
        with Cuda() as gpu:
            resident = ResidentSearch(gpu, database, batch)
            allocation, upload = resident.allocated, resident.upload_ms
            for row in results:
                count = row["batch"]
                search = resident.request(query[:count])
                ms, ids = timed(search, repeats)
                row.update(gpuMs=ms, gpuQps=count * 1000 / ms, gpuIds=ids.tolist(),
                           speedup=row["cpuMs"] / ms,
                           agree=int(np.count_nonzero(ids == row["cpuIds"])))
            if continuous:
                load = sustained(search, ids)
    elif continuous:
        load = sustained(lambda: np.argmax(query @ database.T, axis=1), ids)
    chosen = results[-1].get("gpuIds", results[-1]["cpuIds"])
    similarity = np.einsum("ij,ij->i", database[chosen], query)
    return dict(rows=rows, batch=batch, noise=noise, device=device, repeats=repeats,
                databaseBytes=database.nbytes, allocatedBytes=allocation, uploadMs=upload,
                results=results, continuous=load, source=source.tolist(), similarity=similarity.tolist(),
                hits=int(np.count_nonzero(source == chosen)))


def match(vectors, device):
    if (not isinstance(vectors, list) or not 2 <= len(vectors) <= 48 or
            not all(isinstance(v, list) and len(v) == DIM
                    and all(type(n) in (int, float) and -10 <= n <= 10 for n in v)
                    for v in vectors)):
        raise ValueError("请提供 2 到 48 条 512 维图像特征，每个分量范围为 -10 至 10")
    data = normalize(np.asarray(vectors, np.float32))
    q, database = data[:1], data[1:]
    cpu = (q @ database.T)[0]
    values = cpu
    if device == "cuda":
        from accelerator import Cuda
        with Cuda() as gpu:
            # Remove padded rows before ranking, including when all scores are negative.
            padded = np.pad(database, ((0, -len(database) % 8), (0, 0)))
            op = ResidentSearch(gpu, padded, 1).request(q, all_scores=True)
            values = op()[0, :len(database)]
    return dict(device=device, scores=np.clip(values, -1, 1).tolist(),
                maxError=float(np.abs(values - cpu).max()))


def run(params, device):
    if not isinstance(params, dict) or device not in ('cpu', 'cuda'):
        raise ValueError("请选择 CPU 或 CUDA 并提供有效检索参数")
    action = params.get("action", "benchmark")
    if action == "match" and set(params) <= {"action", "vectors"}:
        return match(params.get("vectors"), device)
    if action != "benchmark" or set(params) - {"action", "rows", "batch", "noise", "continuous"}:
        raise ValueError("不支持的检索任务或参数")
    rows, batch, noise = params.get("rows", 100_000), params.get("batch", 32), params.get("noise", .04)
    if type(rows) is not int or rows not in ROWS:
        raise ValueError("库容量可选 1 万、10 万或 100 万条")
    if type(batch) is not int or batch not in BATCHES:
        raise ValueError("每批查询数可选 1、8、16 或 32")
    if type(noise) not in (int, float) or not 0 <= noise <= .4:
        raise ValueError("噪声标准差需在 0 到 0.4 之间")
    continuous = params.get("continuous", False)
    if type(continuous) is not bool:
        raise ValueError("请选择是否连续检索 4 秒")
    return benchmark(rows, batch, noise, device, continuous)

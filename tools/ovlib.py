"""Read Overture Maps GeoParquet from the public S3 bucket with HTTP range requests,
keeping only row groups whose bbox overlaps a box. Build-time helper, not part of the game."""
import io, re, requests, pyarrow as pa, pyarrow.parquet as pq

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
RELEASE = "release/2026-12-16.0"
S = requests.Session()

class RangeFile(io.RawIOBase):
    def __init__(self, url, size, block=2_000_000):
        self.url, self.size, self.pos, self.block = url, size, 0, block
        self.buf, self.buf_start = b"", 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def _fetch(self, start, end):
        for _ in range(4):
            try:
                r = S.get(self.url, headers={"Range": f"bytes={start}-{end}"}, timeout=120)
                if r.status_code in (200, 206): return r.content
            except requests.RequestException:
                pass
        raise IOError(f"range fail {start}-{end}")
    def read(self, n=-1):
        if n < 0: n = self.size - self.pos
        n = min(n, self.size - self.pos)
        if n <= 0: return b""
        s, e = self.pos, self.pos + n
        if not (self.buf_start <= s and e <= self.buf_start + len(self.buf)):
            fetch_end = min(self.size, max(e, s + self.block)) - 1
            self.buf, self.buf_start = self._fetch(s, fetch_end), s
        out = self.buf[s - self.buf_start: e - self.buf_start]
        self.pos = e
        return out
    def readinto(self, b):
        d = self.read(len(b)); b[:len(d)] = d; return len(d)

def list_parts(theme, typ):
    keys, marker = [], ""
    while True:
        r = S.get(BUCKET, params={"prefix": f"{RELEASE}/theme={theme}/type={typ}/", "marker": marker})
        found = re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", r.text)
        keys += [(k, int(s)) for k, s in found]
        if "<IsTruncated>true" not in r.text: return keys
        marker = keys[-1][0]

def read_box(theme, typ, box, columns, row_filter=None, max_groups=None):
    """box = (xmin, ymin, xmax, ymax). Yields pyarrow tables per matching row group."""
    x0, y0, x1, y1 = box
    for key, size in list_parts(theme, typ):
        f = pq.ParquetFile(pa.PythonFile(RangeFile(BUCKET + key, size), mode="r"))
        md = f.metadata
        names = [md.schema.column(i).path for i in range(md.num_columns)]
        idx = {n: names.index(n) for n in ("bbox.xmin", "bbox.xmax", "bbox.ymin", "bbox.ymax")}
        hits = []
        for g in range(md.num_row_groups):
            rg = md.row_group(g)
            st = {n: rg.column(i).statistics for n, i in idx.items()}
            if any(s is None or not s.has_min_max for s in st.values()): hits.append(g); continue
            if st["bbox.xmax"].max < x0 or st["bbox.xmin"].min > x1 or st["bbox.ymax"].max < y0 or st["bbox.ymin"].min > y1: continue
            hits.append(g)
        print(f"{key.split('/')[-1][:12]}: {len(hits)}/{md.num_row_groups} row groups", flush=True)
        for g in hits:
            yield f.read_row_group(g, columns=columns)

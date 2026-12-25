#!/usr/bin/env python3
import mmap, os, signal, time

CAP_MB, FLOOR_MB, STEP_MB = 1536, 1200, 128

def available_mb():
    with open("/proc/meminfo") as f:
        for line in f:
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024

def touch(m):
    for off in range(0, len(m), mmap.PAGESIZE):
        m[off] = 1

signal.alarm(600)
chunks = []
while len(chunks) * STEP_MB < CAP_MB and available_mb() - STEP_MB > FLOOR_MB:
    m = mmap.mmap(-1, STEP_MB << 20,
                  flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS)
    touch(m)
    chunks.append(m)
    time.sleep(0.2)
print(f"pid={os.getpid()} holding {len(chunks) * STEP_MB} MB", flush=True)
while True:
    if chunks:
        chunks[0].madvise(mmap.MADV_DONTNEED)
        touch(chunks[0])
    time.sleep(1)

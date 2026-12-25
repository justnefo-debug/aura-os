#!/usr/bin/env python3
import os, signal

signal.alarm(600)
os.sched_setaffinity(0, {0})
for nice in (0, 19):
    pid = os.fork()
    if pid == 0:
        signal.alarm(600)
        os.nice(nice)
        while True:
            pass
    print(f"pid={pid} nice={nice} cpu=0", flush=True)
for _ in range(2):
    os.wait()

#!/usr/bin/env python3
import fcntl, os, signal, time

A, B = "/tmp/aura_a.lock", "/tmp/aura_b.lock"
signal.alarm(600)
for name, first, second, mb in (("P1", A, B, 5), ("P2", B, A, 100)):
    if os.fork() == 0:
        signal.alarm(600)
        ballast = bytearray(b"x") * (mb << 20)
        f1 = open(first, "w")
        fcntl.flock(f1, fcntl.LOCK_EX)
        print(f"{name} pid={os.getpid()} holds {first}", flush=True)
        time.sleep(2)
        f2 = open(second, "w")
        fcntl.flock(f2, fcntl.LOCK_EX)
        print(f"{name} SURVIVED: got both locks, finished", flush=True)
        os._exit(0)
for _ in range(2):
    pid, status = os.wait()
    print(f"pid={pid} exit={os.waitstatus_to_exitcode(status)}", flush=True)

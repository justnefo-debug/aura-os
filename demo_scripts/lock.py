#!/usr/bin/env python3
import fcntl, os, signal, time

signal.alarm(600)
for role, delay in (("holder", 0), ("waiter", 1)):
    if os.fork() == 0:
        signal.alarm(600)
        time.sleep(delay)
        f = open("/tmp/aura_demo.lock", "w")
        print(f"{role} pid={os.getpid()} requesting", flush=True)
        fcntl.flock(f, fcntl.LOCK_EX)
        print(f"{role} pid={os.getpid()} acquired", flush=True)
        time.sleep(600)
        os._exit(0)
for _ in range(2):
    os.wait()

"""Runs one job (page count, PDF extraction or AI suggestion) in a SEPARATE short-lived process.

Why: Python and MuPDF never give memory back to the system, so a web process that reads PDFs stays big for ever.
A child process that ends after every job returns ALL its memory. Up to MAX_JOBS (default 3) children run at the
same time; a watchdog kills a job that grows past MAX_JOB_MB or runs longer than JOB_TIMEOUT, so one huge PDF can
never take the whole machine down. This file imports nothing heavy: the heavy imports happen in the child only.

RAM rule of thumb: MAX_JOBS x MAX_JOB_MB + about 100 MB must fit in the machine's memory
(3 x 500 MB needs ~1.6 GB; on a 1 GB machine use MAX_JOBS=1 or 2, or lower MAX_JOB_MB).
"""
import logging
import multiprocessing as mp
import os
import signal
import tempfile
import threading
import time

log = logging.getLogger("mocktest")
MAX_JOBS = max(1, int(os.getenv("MAX_JOBS", "3")))      # PDFs processed at the same time
MAX_JOB_MB = int(os.getenv("MAX_JOB_MB", "500"))        # kill ONE job that uses more than this (it plus its Tesseract children)
JOB_TIMEOUT = int(os.getenv("JOB_TIMEOUT", "1800"))     # seconds per PDF (keep below the gunicorn timeout)
QUEUE_WAIT = int(os.getenv("QUEUE_WAIT", "1800"))       # how long a job waits for a free slot
_slot = threading.BoundedSemaphore(MAX_JOBS)


def _child(conn, kind, kwargs):
    """Child process entry. Imports the heavy modules here, runs the job, sends (payload, status, ai_used) back."""
    try:
        os.setsid()  # own process group: the watchdog can kill the job and Tesseract together
    except Exception:
        pass
    os.environ.setdefault("PAGE_CACHE", "100")  # small per-page data kept in memory (see figures.py)
    os.environ.setdefault("OMP_THREAD_LIMIT", str(max(1, (os.cpu_count() or 2) // MAX_JOBS)))  # Tesseract threads per job
    try:
        logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(),
                            format="%(asctime)s %(levelname)s %(name)s: %(message)s")
        import jobs
        res = getattr(jobs, kind)(**kwargs)
        payload, code = res if isinstance(res, tuple) else (res, 200)
        conn.send((payload, code, jobs.AI_USED[0]))
    except MemoryError:
        conn.send(({"error": "This PDF needs more memory than the server has. Try a PDF with fewer pages."}, 413, False))
    except Exception:
        log.exception("Job %s failed", kind)
        conn.send(({"error": "Something went wrong on the server. Please try again."}, 500, False))
    finally:
        conn.close()


def _rss_mb(pid):
    """Memory (MB) of a process plus its children (Tesseract). Linux only; returns 0 elsewhere."""
    try:
        procs = {}
        for d in os.listdir("/proc"):
            if d.isdigit():
                try:
                    st = open(f"/proc/{d}/status").read()
                except OSError:
                    continue
                ppid = int(st.split("PPid:")[1].split()[0])
                rss = int(st.split("VmRSS:")[1].split()[0]) if "VmRSS:" in st else 0
                procs[int(d)] = (ppid, rss)
        want, grew = {pid}, True
        while grew:
            grew = False
            for p, (pp, _r) in procs.items():
                if pp in want and p not in want:
                    want.add(p)
                    grew = True
        return sum(procs[p][1] for p in want if p in procs) // 1024
    except Exception:
        return 0


def run_job(kind, **kwargs):
    """Run jobs.<kind>(**kwargs) in a child process. Returns (payload_dict, http_status, ai_used).
    At most MAX_JOBS run at once; the others wait here for a free slot."""
    if not _slot.acquire(timeout=QUEUE_WAIT):
        return {"error": f"The server has been busy with other PDFs for {QUEUE_WAIT // 60} minutes. Please try again later."}, 503, False
    proc = None
    try:
        ctx = mp.get_context("spawn")  # a fresh, clean interpreter: nothing inherited from the web server
        recv, send = ctx.Pipe(duplex=False)
        proc = ctx.Process(target=_child, args=(send, kind, kwargs), daemon=True)
        proc.start()
        send.close()
        t0, last_mem, result = time.time(), 0.0, None
        while True:
            if recv.poll(0.4):
                try:
                    result = recv.recv()
                except EOFError:
                    pass
                break
            if not proc.is_alive():
                break
            now = time.time()
            if now - t0 > JOB_TIMEOUT:
                log.warning("Job %s timed out after %d s", kind, JOB_TIMEOUT)
                _kill(proc)
                return {"error": f"This PDF took longer than {JOB_TIMEOUT // 60} minutes to process. Try fewer pages or a simpler PDF."}, 504, False
            if now - last_mem >= 1.5:  # scanning /proc is not free: check memory every 1.5 s, not every 0.4 s
                last_mem = now
                mb = _rss_mb(proc.pid)
                if mb > MAX_JOB_MB:
                    log.warning("Job %s used %d MB (limit %d): stopped", kind, mb, MAX_JOB_MB)
                    _kill(proc)
                    return {"error": f"This PDF needs more memory than one job may use ({MAX_JOB_MB} MB). Try a PDF with fewer pages."}, 413, False
        proc.join(5)
        if result is None:
            code = proc.exitcode
            log.warning("Job %s: worker ended without a result (exit code %s)", kind, code)
            if code in (-9, -137):  # SIGKILL: almost always the system's out-of-memory killer
                return {"error": "The server ran out of memory while reading this PDF. Try a PDF with fewer pages."}, 413, False
            return {"error": "The PDF could not be processed (the worker stopped unexpectedly). Try again, or try a smaller PDF."}, 500, False
        return result
    finally:
        if proc is not None:
            _kill(proc)
        _slot.release()


def _kill(proc):
    try:
        if proc.is_alive():
            try:
                os.killpg(proc.pid, signal.SIGKILL)  # the job and anything it started (Tesseract)
            except Exception:
                proc.kill()
        proc.join(2)
    except Exception:
        pass


def save_upload(file_storage):
    """Stream the upload to a temp file (never as one big bytes object in the web process). Returns the path."""
    fd, path = tempfile.mkstemp(suffix=".pdf", prefix="mock_")
    os.close(fd)
    file_storage.save(path)
    return path
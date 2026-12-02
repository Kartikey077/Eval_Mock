# gunicorn -c gunicorn.conf.py app:app   (small server: the PDF work happens in child processes, see runner.py)
bind = "0.0.0.0:8000"        # change to match your nginx / firewall setup
workers = 1                  # MUST stay 1: the job list and the process slots live in this one process
threads = 8                  # polling requests + /api/suggest calls; the PDF work itself runs in child processes
timeout = 2000               # longer than JOB_TIMEOUT (1800 s) in runner.py
graceful_timeout = 60
worker_tmp_dir = "/dev/shm"  # gunicorn's heartbeat file in RAM, no disk writes
# max_requests is deliberately NOT set: the page polls the job every 1.5 s, so a restart "every 200 requests" would
# kill the worker in the middle of a long PDF and the user would get "Job not found".
accesslog = "-"
errorlog = "-"
# nginx (if used) needs:  client_max_body_size 120m;  proxy_read_timeout 300s;
FROM python:3.13-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY robot.py login.py ./

ENV PYTHONUNBUFFERED=1 DATA_DIR=/data
VOLUME /data

# « unhealthy » dans Coolify = pas encore connecté, ou arrêté par Instagram.
HEALTHCHECK --interval=5m --start-period=1m CMD test -f /data/session.json -a ! -f /data/blocked.txt

CMD ["python", "robot.py"]

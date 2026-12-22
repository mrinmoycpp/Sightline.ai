# syntax=docker/dockerfile:1
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENGINE_WORKSPACE_ROOT=/tmp/sightline-workspaces
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && adduser --disabled-password --gecos "" appuser \
    && mkdir -p /tmp/sightline-workspaces \
    && chown -R appuser:appuser /tmp/sightline-workspaces /app
COPY --chown=appuser:appuser . .
USER appuser
EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; req=urllib.request.Request('http://127.0.0.1:8001/health'); req.add_header('X-Engine-Token', __import__('os').environ['ENGINE_AUTH_TOKEN']); urllib.request.urlopen(req, timeout=3)" || exit 1
CMD ["uvicorn", "sightline.api:app", "--host", "0.0.0.0", "--port", "8001"]

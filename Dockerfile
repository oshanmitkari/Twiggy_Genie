# One image serves everything: /api (REST), /mcp (MCP server) and / (Genie web app).

# --- 1. build the React app ---------------------------------------------------
FROM node:24-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# --- 2. Python runtime ----------------------------------------------------------
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000
WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install -r backend/requirements.txt

# Layout mirrors the repo, so app/config.py finds data/ and frontend/dist/ the same way as locally.
COPY data/ data/
COPY backend/app/ backend/app/
COPY --from=web /web/dist/ frontend/dist/

RUN useradd --create-home --uid 10001 app && mkdir -p /app/var && chown app /app/var
USER app

# SQLite lives in /app/var. The app seeds the 120 restaurants / 3,000 dishes on first start,
# so an ephemeral disk is fine for a demo (users and orders reset on redeploy).
ENV DATABASE_URL=sqlite:////app/var/twiggy.db
WORKDIR /app/backend
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/api/health', timeout=4)"
# --proxy-headers so redirects/URLs use https behind Render's proxy
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]

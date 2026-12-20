FROM node:24-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build
FROM python:3.12-slim-bookworm
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client ca-certificates libgomp1 fonts-wqy-zenhei && rm -r /var/lib/apt/lists/* && useradd -r -u 10001 -m nda
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY alembic.ini ./
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY frontend/licenses/OpenPacketLab/ ./frontend/licenses/OpenPacketLab/
COPY migrations ./migrations
COPY --from=ui /ui/dist ./frontend/dist
RUN mkdir -p /srv/storage && chown nda /srv/storage
ENV NDA_DATA=/srv/storage PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER nda
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/status')"
CMD ["python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--workers","1"]

# Single-container image for Render (or any host that exposes one web port).
# The built web app and the API share one origin, and Mosquitto runs on localhost
# inside the container. Build from the repository root:
#   docker build -f render/Dockerfile .
FROM node:22-alpine AS web
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends mosquitto \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/twin
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app app
COPY simulator simulator
COPY infrastructure/routing infrastructure/routing
COPY scripts/serve.py scripts/serve.py
COPY --from=web /app/dist frontend/dist
COPY render/mosquitto.conf /etc/mosquitto/render.conf
COPY render/start.sh /usr/local/bin/start
RUN sed -i 's/\r$//' /usr/local/bin/start /etc/mosquitto/render.conf \
 && chmod +x /usr/local/bin/start
ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/opt/twin \
    ROAD_GRAPH=/opt/twin/infrastructure/routing/prishtina-roads.json.gz \
    MQTT_HOST=127.0.0.1 \
    PORT=10000
EXPOSE 10000
CMD ["start"]

FROM python:3.12-slim
WORKDIR /opt/twin
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app app
COPY simulator simulator
COPY infrastructure/routing infrastructure/routing
ENV PYTHONUNBUFFERED=1 ROAD_GRAPH=/opt/twin/infrastructure/routing/prishtina-roads.json.gz
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--proxy-headers","--forwarded-allow-ips=*"]

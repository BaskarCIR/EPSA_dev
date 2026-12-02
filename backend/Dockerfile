# Use Python 3.11 slim image as base
FROM python:3.11-slim

# Every Python dependency ships manylinux wheels with its own native libs
# (rasterio/pyproj/shapely bundle GDAL/PROJ/GEOS), so no build toolchain or
# system GDAL is needed. libexpat1 is reinstalled to pick up Debian security
# fixes. Keep this layer and the requirements layer identical to the `base`
# stage in Dockerfile.worker so the API and worker images share them.
RUN apt-get update && \
    apt-get install -y --no-install-recommends libexpat1 && \
    rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy requirements first for better caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .

# Expose port
EXPOSE 8000

# Health check (matches app.api.v1.endpoints.health → GET /api/v1/health).
# Python instead of curl: the slim base image has no curl.
HEALTHCHECK --interval=30s --timeout=30s --start-period=5s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/v1/health', timeout=10)"]

# Production command with Gunicorn + Uvicorn workers
CMD ["gunicorn", "app.main:app", "--bind", "0.0.0.0:8000", "--workers", "4", "--worker-class", "uvicorn.workers.UvicornWorker", "--timeout", "120", "--keep-alive", "5"]

# Development command (commented out)
# CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

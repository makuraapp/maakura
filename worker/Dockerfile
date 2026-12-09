# syntax=docker/dockerfile:1.7

# Stage 1: Builder (compile any native wheels with gcc/libpq-dev using uv)
FROM python:3.12-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv

WORKDIR /app

# Install build-time toolchain only in the builder stage
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean && \
    apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libpq-dev

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# Install production runtime dependencies only (excludes pytest/dev tools from pyproject.toml)
COPY pyproject.toml ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv venv /opt/venv && \
    uv pip install --python /opt/venv/bin/python --requirement pyproject.toml

# Stage 2: Slim Production Runner
FROM python:3.12-slim AS runner

WORKDIR /app

# Install only lightweight runtime shared library (no gcc, no dev headers)
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean && \
    apt-get update && apt-get install -y --no-install-recommends \
    libpq5

# Copy pre-built virtual environment from builder
COPY --from=builder /opt/venv /opt/venv

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Copy runtime application code and sample spider fallback
COPY src ./src
COPY sample_spider ./sample_spider

# Run worker by default
CMD ["python", "-m", "src.main", "run-worker"]

# Redis Caching Implementation for Full Report Data

## Overview

This document describes the Redis caching implementation for the `/stream` endpoint in the full report data API. The caching system is designed to improve performance by storing completed report data and automatically invalidating cache when constraint map data changes.

## Features

### 🚀 Performance Benefits
- **Faster Response Times**: Cached reports return immediately without re-processing
- **Reduced Server Load**: Avoids expensive computations for repeated requests
- **Better User Experience**: Instant report retrieval for unchanged data

### 🔄 Smart Cache Invalidation
- **Automatic Invalidation**: Cache is cleared when constraint map data changes
- **Hash-based Validation**: Uses constraint map hash to detect changes
- **Pattern-based Deletion**: Efficiently removes all cached data for a project

### 🛡️ Fallback Support
- **Redis Primary**: Uses Redis for distributed caching
- **Memory Fallback**: Falls back to in-memory cache if Redis is unavailable
- **Graceful Degradation**: System continues working even if caching fails

## Implementation Details

### Cache Key Generation

```python
def generate_cache_key(project_id: str, state_code: str, geojson_hash: str) -> str:
    """Generate a cache key for the full report data"""
    return cache_service.generate_key("full_report", project_id, state_code, geojson_hash)
```

**Key Components:**
- `project_id`: Unique project identifier
- `state_code`: State for executive summary data
- `geojson_hash`: MD5 hash of the input GeoJSON for consistency

### Cache Validation

```python
async def check_cache_validity(project_id: str, cached_constraint_hash: str) -> bool:
    """Check if the cached data is still valid by comparing constraint map hashes"""
    current_constraint_hash = await get_constraint_map_hash(project_id)
    return cached_constraint_hash == current_constraint_hash
```

**Validation Process:**
1. Retrieve current constraint map hash from Firebase
2. Compare with cached constraint map hash
3. Return `True` if hashes match (cache is valid)
4. Return `False` if hashes differ (constraint map changed)

### Cache Data Structure

```python
cache_data = {
    'results': {
        'executive_summary': {...},
        'constraint_map_analysis': {...},
        'site_access': {...},
        # ... all report sections
    },
    'task_timings': {
        'executive_summary': {'time_taken': 1.5, 'status': 'completed'},
        # ... timing for each section
    },
    'total_time': 45.2,
    'constraint_hash': 'abc123...',  # For validation
    'performance_analysis': {
        'avg_task_time': 2.8,
        'fastest_task': 'executive_summary',
        'slowest_task': 'environmental_due_diligence'
    },
    'cached_at': 1640995200.0
}
```

## API Endpoints

### 1. Full Report Data Stream (Cached)
**Endpoint:** `POST /api/v1/full-report-data/stream`

**Cache Behavior:**
- Checks for existing cached data
- Validates cache using constraint map hash
- Returns cached data if valid
- Generates new data if cache invalid/missing
- Caches results after generation

**Response Format:**
```json
{
    "type": "section_complete",
    "section": "executive_summary",
    "data": {...},
    "completed": 1,
    "total": 15,
    "timing": {"time_taken": 0, "status": "completed", "cached": true},
    "cached": true
}
```

### 2. Cache Invalidation
**Endpoint:** `DELETE /api/v1/full-report-data/cache/{project_id}`

**Purpose:** Manually invalidate cache for a specific project

**Response:**
```json
{
    "status": "success",
    "message": "Invalidated 3 cache entries for project test_123",
    "deleted_count": 3
}
```

### 3. Cache Status
**Endpoint:** `GET /api/v1/full-report-data/cache/status`

**Purpose:** Get cache statistics and health information

**Response:**
```json
{
    "status": "success",
    "cache_stats": {
        "redis_available": true,
        "cache_provider": "Redis",
        "default_ttl": 3600,
        "hit_rate": "85.2%",
        "redis_info": {
            "version": "6.2.6",
            "connected_clients": 5,
            "used_memory_human": "2.1M"
        }
    }
}
```

## Automatic Cache Invalidation

### Trigger Points
Cache is automatically invalidated when:

1. **Constraint Map Generation** (`POST /api/v1/geoprocessing/constraint-map`)
2. **Streaming Constraint Map** (`POST /api/v1/geoprocessing/constraint-map/stream`)

### Invalidation Process
```python
# After saving constraint map to Firebase
pattern = f"full_report:{request.project_id}:*"
deleted_count = cache_service.clear_pattern(pattern)
logger.info(f"Invalidated {deleted_count} cached report entries for project {request.project_id}")
```

## Configuration

### Environment Variables
```bash
# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_DB=0
REDIS_PASSWORD=your_password  # Optional
REDIS_USE_SSL=false
```

### Cache Settings
- **Default TTL**: 24 hours (86400 seconds)
- **Key Pattern**: `full_report:{project_id}:{state_code}:{geojson_hash}`
- **Fallback**: In-memory LRU cache (1000 entries)

## Usage Examples

### 1. Generate Report (First Time)
```bash
curl -X POST "http://localhost:8000/api/v1/full-report-data/stream" \
  -H "Content-Type: application/json" \
  -d '{
    "project_id": "test_123",
    "state_code": "TX",
    "geojson": {...}
  }'
```
**Result:** Generates new report and caches it

### 2. Retrieve Cached Report
```bash
# Same request as above
```
**Result:** Returns cached data immediately

### 3. Update Constraint Map
```bash
curl -X POST "http://localhost:8000/api/v1/geoprocessing/constraint-map/stream" \
  -H "Content-Type: application/json" \
  -d '{
    "project_id": "test_123",
    "boundary_geojson": {...}
  }'
```
**Result:** Automatically invalidates cached report data

### 4. Manual Cache Invalidation
```bash
curl -X DELETE "http://localhost:8000/api/v1/full-report-data/cache/test_123"
```
**Result:** Manually clears all cached data for the project

## Testing

### Run Cache Test
```bash
cd EPSA-Backend
python test_cache.py
```

**Test Coverage:**
- Cache key generation
- Set/Get operations
- Cache invalidation
- Statistics and health checks
- Pattern-based deletion

### Expected Output
```
🧪 Testing Redis Cache Functionality for Full Report Data
============================================================

1. Testing cache key generation...
   GeoJSON Hash: a1b2c3d4e5f6...
   Cache Key: full_report:test_project_123:TX:a1b2c3d4e5f6...

2. Testing cache operations...
   Cache SET: ✅ Success
   Cache GET: ✅ Success - Retrieved 2 sections

3. Testing cache invalidation...
   Pattern deletion: 1 keys deleted
   ✅ Cache successfully deleted

4. Testing cache statistics...
   Cache Provider: Redis
   Redis Available: True
   Hit Rate: 85.2%

5. Testing cache health check...
   Status: healthy
   Redis Connection: ok
   Redis Operations: ok

============================================================
✅ Cache functionality test completed!
```

## Monitoring and Debugging

### Log Messages
- **Cache Hit**: `Using cached data for project {project_id}`
- **Cache Miss**: `No cached data found for project {project_id}, generating new report`
- **Cache Invalid**: `Cache invalid for project {project_id} - constraint map changed`
- **Cache Set**: `Cached full report data for project {project_id} with key: {cache_key}`
- **Cache Invalidation**: `Invalidated {count} cached report entries for project {project_id}`

### Performance Metrics
- **Cache Hit Rate**: Percentage of requests served from cache
- **Average Response Time**: Reduced for cached requests
- **Server Load**: Decreased due to cached responses

## Troubleshooting

### Common Issues

1. **Redis Connection Failed**
   - Check Redis server status
   - Verify connection parameters
   - System falls back to in-memory cache

2. **Cache Not Working**
   - Check cache service logs
   - Verify Redis configuration
   - Run cache health check

3. **Stale Cache Data**
   - Constraint map changes should auto-invalidate
   - Use manual invalidation endpoint
   - Check constraint map hash generation

### Debug Commands
```bash
# Check Redis status
redis-cli ping

# Monitor Redis operations
redis-cli monitor

# Check cache keys
redis-cli keys "full_report:*"

# Get cache statistics
curl http://localhost:8000/api/v1/full-report-data/cache/status
```

## Best Practices

1. **Monitor Cache Hit Rate**: Aim for >80% hit rate
2. **Set Appropriate TTL**: Balance freshness vs performance
3. **Monitor Memory Usage**: Ensure Redis has sufficient memory
4. **Regular Health Checks**: Monitor cache service health
5. **Backup Strategy**: Consider Redis persistence for critical data

## Future Enhancements

1. **Cache Warming**: Pre-populate cache for popular projects
2. **Compression**: Compress cached data to reduce memory usage
3. **Cache Analytics**: Detailed cache performance metrics
4. **Multi-level Caching**: L1 (memory) + L2 (Redis) cache hierarchy
5. **Cache Expiration Policies**: Different TTL for different data types 
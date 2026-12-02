"""
Cache Service for EPSA Backend
Provides Redis caching with fallback to in-memory cache
"""

import json
import base64
import time
import logging
import hashlib
from typing import Optional, Dict, Any, Union, Callable
from functools import wraps
from collections import OrderedDict
import redis
from app.core.config import settings

logger = logging.getLogger(__name__)

class CacheService:
    """
    Centralized cache service supporting Redis with in-memory fallback
    """
    
    def __init__(self):
        self.redis_client = None
        self.redis_available = False
        self.fallback_cache = None
        self.default_ttl = 3600  # 1 hour default
        
        self._initialize_redis()
        self._initialize_fallback_cache()
    
    def _initialize_redis(self):
        """Initialize Redis connection with error handling"""
        try:
            redis_host = getattr(settings, 'REDIS_HOST', 'localhost')
            redis_port = getattr(settings, 'REDIS_PORT', 6379)
            redis_db = getattr(settings, 'REDIS_DB', 0)
            redis_password = getattr(settings, 'REDIS_PASSWORD', None)
            redis_use_ssl = getattr(settings, 'REDIS_USE_SSL', False)
            
            # Build connection parameters
            connection_params = {
                "host": redis_host,
                "port": redis_port,
                "db": redis_db,
                "decode_responses": True,
                "socket_connect_timeout": 5,
                "socket_timeout": 5,
                "retry_on_timeout": True,
                "health_check_interval": 30,
                "max_connections": 20
            }
            
            # Only add password if it's provided and not empty
            if redis_password and redis_password.strip():
                connection_params["password"] = redis_password.strip()
            # If no password is configured, don't add password parameter at all
            
            # Add SSL if configured
            if redis_use_ssl:
                connection_params["ssl"] = True
                connection_params["ssl_cert_reqs"] = None  # Disable certificate verification for development
            
            self.redis_client = redis.Redis(**connection_params)
            
            # Test connection with a simple ping
            self.redis_client.ping()
            self.redis_available = True
            logger.info(f"Redis connection established successfully to {redis_host}:{redis_port}")
            
        except redis.AuthenticationError as e:
            logger.warning(f"Redis authentication failed: {str(e)}. Check REDIS_PASSWORD configuration.")
            self.redis_available = False
            self.redis_client = None
        except redis.ConnectionError as e:
            logger.warning(f"Redis connection failed: {str(e)}. Redis server may not be running.")
            self.redis_available = False
            self.redis_client = None
        except Exception as e:
            logger.warning(f"Redis initialization failed: {str(e)}. Using in-memory cache fallback.")
            self.redis_available = False
            self.redis_client = None
    
    def _initialize_fallback_cache(self):
        """Initialize in-memory LRU cache as fallback"""
        if not self.redis_available:
            self.fallback_cache = LRUCache(maxsize=1000)
            logger.info("In-memory LRU cache initialized")
    
    def generate_key(self, prefix: str, *args, **kwargs) -> str:
        """
        Generate a consistent cache key from prefix and arguments
        
        Args:
            prefix: Cache key prefix (e.g., 'exec_summary', 'user_data')
            *args: Positional arguments to include in key
            **kwargs: Keyword arguments to include in key
            
        Returns:
            Consistent cache key string
        """
        # Create a sorted representation of arguments
        key_parts = [prefix]
        
        # Add positional arguments
        for arg in args:
            key_parts.append(str(arg))
        
        # Add sorted keyword arguments
        for key, value in sorted(kwargs.items()):
            key_parts.append(f"{key}:{value}")
        
        # Join and hash for consistent length
        key_string = ":".join(key_parts)
        return hashlib.md5(key_string.encode()).hexdigest()
    
    def get(self, key: str) -> Optional[Dict[str, Any]]:
        """
        Get data from cache (Redis or fallback)
        
        Args:
            key: Cache key
            
        Returns:
            Cached data or None if not found
        """
        try:
            if self.redis_available and self.redis_client:
                cached_data = self.redis_client.get(key)
                if cached_data:
                    logger.debug(f"Cache HIT (Redis): {key}")
                    return json.loads(cached_data)
                else:
                    logger.debug(f"Cache MISS (Redis): {key}")
                    
            elif self.fallback_cache:
                cached_data = self.fallback_cache.get(key)
                if cached_data:
                    logger.debug(f"Cache HIT (Memory): {key}")
                    return json.loads(cached_data)
                else:
                    logger.debug(f"Cache MISS (Memory): {key}")
                    
        except Exception as e:
            logger.warning(f"Cache retrieval error for key {key}: {str(e)}")
        
        return None
    
    def set(self, key: str, data: Dict[str, Any], ttl: int = None) -> bool:
        """
        Set data in cache (Redis or fallback)
        
        Args:
            key: Cache key
            data: Data to cache
            ttl: Time to live in seconds (uses default if None)
            
        Returns:
            True if successful, False otherwise
        """
        try:
            ttl = ttl or self.default_ttl
            json_data = json.dumps(data, separators=(',', ':'))
            
            if self.redis_available and self.redis_client:
                self.redis_client.setex(key, ttl, json_data)
                logger.debug(f"Data cached in Redis: {key} (TTL: {ttl}s)")
                return True
                
            elif self.fallback_cache:
                self.fallback_cache.set(key, json_data, ttl)
                logger.debug(f"Data cached in Memory: {key} (TTL: {ttl}s)")
                return True
                
        except Exception as e:
            logger.warning(f"Cache storage error for key {key}: {str(e)}")
        
        return False

    def incr(self, key: str, ttl: int) -> Optional[int]:
        """Increment a fixed-window counter and return its new value.

        The window starts at the first increment and lasts ``ttl`` seconds.
        Returns None when no cache is reachable, so callers can fail open.
        """
        try:
            if self.redis_available and self.redis_client:
                count = int(self.redis_client.incr(key))
                if count == 1:
                    self.redis_client.expire(key, ttl)
                return count

            elif self.fallback_cache:
                current = self.fallback_cache.get(key)
                count = int(current) + 1 if current else 1
                expires_at = self.fallback_cache.timestamps.get(key) if current else None
                self.fallback_cache.set(key, str(count), ttl)
                if expires_at:
                    self.fallback_cache.timestamps[key] = expires_at
                return count

        except Exception as e:
            logger.warning(f"Cache increment error for key {key}: {str(e)}")

        return None

    def get_bytes(self, key: str) -> Optional[bytes]:
        """
        Get raw bytes from cache (stored as base64 under the hood for Redis decode safety)

        Args:
            key: Cache key

        Returns:
            Cached bytes or None
        """
        try:
            # Prefer Redis
            if self.redis_available and self.redis_client:
                cached_value = self.redis_client.get(key)
                if cached_value:
                    # Value is a base64 string (decode_responses=True)
                    try:
                        return base64.b64decode(cached_value)
                    except Exception:
                        logger.warning(f"Failed to base64-decode cached bytes for key {key}")
                        return None
                else:
                    return None
            # Fallback memory cache
            elif self.fallback_cache:
                cached_value = self.fallback_cache.get(key)
                if cached_value:
                    try:
                        return base64.b64decode(cached_value)
                    except Exception:
                        logger.warning(f"Failed to base64-decode memory cached bytes for key {key}")
                        return None
                else:
                    return None
        except Exception as e:
            logger.warning(f"Cache retrieval error (bytes) for key {key}: {str(e)}")
        return None

    def set_bytes(self, key: str, data: bytes, ttl: int = None) -> bool:
        """
        Set raw bytes to cache. Stores as base64 string for compatibility with Redis client
        configured with decode_responses=True.

        Args:
            key: Cache key
            data: Bytes to cache
            ttl: Time to live in seconds

        Returns:
            True if successful
        """
        try:
            ttl = ttl or self.default_ttl
            b64_value = base64.b64encode(data).decode("ascii")
            if self.redis_available and self.redis_client:
                self.redis_client.setex(key, ttl, b64_value)
                return True
            elif self.fallback_cache:
                self.fallback_cache.set(key, b64_value, ttl)
                return True
        except Exception as e:
            logger.warning(f"Cache storage error (bytes) for key {key}: {str(e)}")
        return False
    
    def delete(self, key: str) -> bool:
        """
        Delete data from cache
        
        Args:
            key: Cache key to delete
            
        Returns:
            True if successful, False otherwise
        """
        try:
            if self.redis_available and self.redis_client:
                result = self.redis_client.delete(key)
                logger.debug(f"Deleted from Redis: {key}")
                return result > 0
                
            elif self.fallback_cache:
                if key in self.fallback_cache.cache:
                    del self.fallback_cache.cache[key]
                    logger.debug(f"Deleted from Memory: {key}")
                    return True
                    
        except Exception as e:
            logger.warning(f"Cache deletion error for key {key}: {str(e)}")
        
        return False
    
    def clear_pattern(self, pattern: str) -> int:
        """
        Clear all keys matching a pattern
        
        Args:
            pattern: Redis pattern (e.g., 'user:*', 'exec_summary:*')
            
        Returns:
            Number of keys deleted
        """
        try:
            if self.redis_available and self.redis_client:
                keys = self.redis_client.keys(pattern)
                if keys:
                    deleted = self.redis_client.delete(*keys)
                    logger.info(f"Cleared {deleted} Redis keys matching pattern: {pattern}")
                    return deleted
                    
            elif self.fallback_cache:
                # For in-memory cache, we can't use patterns easily
                # Just clear the entire cache
                count = len(self.fallback_cache.cache)
                self.fallback_cache.cache.clear()
                logger.info(f"Cleared in-memory cache ({count} keys)")
                return count
                
        except Exception as e:
            logger.warning(f"Cache clear pattern error: {str(e)}")
        
        return 0
    
    def get_stats(self) -> Dict[str, Any]:
        """
        Get cache statistics
        
        Returns:
            Dictionary with cache statistics
        """
        stats = {
            "redis_available": self.redis_available,
            "cache_provider": "Redis" if self.redis_available else "Memory",
            "default_ttl": self.default_ttl
        }
        
        if self.redis_available and self.redis_client:
            try:
                info = self.redis_client.info()
                stats.update({
                    "redis_info": {
                        "version": info.get("redis_version"),
                        "connected_clients": info.get("connected_clients"),
                        "used_memory_human": info.get("used_memory_human"),
                        "keyspace_hits": info.get("keyspace_hits"),
                        "keyspace_misses": info.get("keyspace_misses"),
                        "total_commands_processed": info.get("total_commands_processed")
                    }
                })
                
                # Calculate hit rate
                hits = info.get("keyspace_hits", 0)
                misses = info.get("keyspace_misses", 0)
                total = hits + misses
                if total > 0:
                    stats["hit_rate"] = f"{(hits / total * 100):.2f}%"
                else:
                    stats["hit_rate"] = "0.00%"
                    
            except Exception as e:
                stats["redis_error"] = str(e)
        
        elif self.fallback_cache:
            stats.update({
                "memory_cache_size": len(self.fallback_cache.cache),
                "memory_cache_maxsize": self.fallback_cache.maxsize
            })
        
        return stats
    
    def health_check(self) -> Dict[str, Any]:
        """
        Perform cache health check
        
        Returns:
            Health status dictionary
        """
        health = {
            "status": "healthy",
            "timestamp": time.time(),
            "cache_provider": "Redis" if self.redis_available else "Memory"
        }
        
        try:
            if self.redis_available and self.redis_client:
                # Test Redis connection
                self.redis_client.ping()
                health["redis_connection"] = "ok"
                
                # Test basic operations
                test_key = "health_check_test"
                test_data = {"test": "data"}
                
                self.set(test_key, test_data, 10)
                retrieved = self.get(test_key)
                self.delete(test_key)
                
                if retrieved == test_data:
                    health["redis_operations"] = "ok"
                else:
                    health["redis_operations"] = "failed"
                    health["status"] = "unhealthy"
                    
            elif self.fallback_cache:
                # Test in-memory cache
                test_key = "health_check_test"
                test_data = {"test": "data"}
                
                self.fallback_cache.set(test_key, json.dumps(test_data), 10)
                retrieved = self.fallback_cache.get(test_key)
                if test_key in self.fallback_cache.cache:
                    del self.fallback_cache.cache[test_key]
                
                if retrieved and json.loads(retrieved) == test_data:
                    health["memory_cache_operations"] = "ok"
                else:
                    health["memory_cache_operations"] = "failed"
                    health["status"] = "unhealthy"
                    
        except Exception as e:
            health["status"] = "unhealthy"
            health["error"] = str(e)
        
        return health


class LRUCache:
    """
    In-memory LRU cache with TTL support
    """
    
    def __init__(self, maxsize: int = 1000):
        self.cache = OrderedDict()
        self.maxsize = maxsize
        self.timestamps = {}  # Track TTL
    
    def get(self, key: str) -> Optional[str]:
        """Get value from cache, respecting TTL"""
        if key in self.cache:
            # Check TTL
            if key in self.timestamps:
                if time.time() > self.timestamps[key]:
                    # Expired, remove
                    del self.cache[key]
                    del self.timestamps[key]
                    return None
            
            # Move to end (LRU)
            self.cache.move_to_end(key)
            return self.cache[key]
        return None
    
    def set(self, key: str, value: str, ttl: int = None):
        """Set value in cache with optional TTL"""
        if key in self.cache:
            self.cache.move_to_end(key)
        
        self.cache[key] = value
        
        # Set TTL
        if ttl:
            self.timestamps[key] = time.time() + ttl
        
        # Evict if over maxsize
        if len(self.cache) > self.maxsize:
            oldest_key = next(iter(self.cache))
            del self.cache[oldest_key]
            if oldest_key in self.timestamps:
                del self.timestamps[oldest_key]


# Global cache service instance
cache_service = CacheService()


def cached(prefix: str, ttl: int = None, key_generator: Callable = None):
    """
    Decorator for caching function results
    
    Args:
        prefix: Cache key prefix
        ttl: Time to live in seconds
        key_generator: Custom key generation function
    
    Usage:
        @cached("user_data", ttl=3600)
        def get_user_data(user_id: int):
            return fetch_user_from_db(user_id)
    """
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        async def async_wrapper(*args, **kwargs):
            # Generate cache key
            if key_generator:
                cache_key = key_generator(*args, **kwargs)
            else:
                cache_key = cache_service.generate_key(prefix, *args, **kwargs)
            
            # Try to get from cache
            cached_result = cache_service.get(cache_key)
            if cached_result is not None:
                return cached_result
            
            # Execute function
            result = await func(*args, **kwargs)
            
            # Cache result
            if result is not None:
                cache_service.set(cache_key, result, ttl)
            
            return result
        
        @wraps(func)
        def sync_wrapper(*args, **kwargs):
            # Generate cache key
            if key_generator:
                cache_key = key_generator(*args, **kwargs)
            else:
                cache_key = cache_service.generate_key(prefix, *args, **kwargs)
            
            # Try to get from cache
            cached_result = cache_service.get(cache_key)
            if cached_result is not None:
                return cached_result
            
            # Execute function
            result = func(*args, **kwargs)
            
            # Cache result
            if result is not None:
                cache_service.set(cache_key, result, ttl)
            
            return result
        
        # Return appropriate wrapper based on function type
        import inspect
        if inspect.iscoroutinefunction(func):
            return async_wrapper
        else:
            return sync_wrapper
    
    return decorator 
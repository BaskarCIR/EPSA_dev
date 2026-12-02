"""
Database Service for EPSA Backend
Provides optimized database connections with pooling, retry logic, and health monitoring
"""

import logging
import time
from typing import Optional, Dict, Any, Generator
from contextlib import contextmanager
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError, DatabaseError, DisconnectionError

try:
    import psycopg2
except ImportError:  # pragma: no cover - optional driver in some test environments
    psycopg2 = None  # type: ignore[assignment]
# Reuse the shared engine from app.core.database to avoid duplicate connection pools
from app.core.database import engine, SessionLocal

logger = logging.getLogger(__name__)


def _retryable_connection_errors() -> tuple[type[BaseException], ...]:
    """Exception types safe for ``except`` — skips mocked/stub driver attrs in tests."""
    errors: list[type[BaseException]] = [OperationalError, DatabaseError, DisconnectionError]
    if psycopg2 is not None:
        for name in ("OperationalError", "InterfaceError"):
            exc_type = getattr(psycopg2, name, None)
            if isinstance(exc_type, type) and issubclass(exc_type, BaseException):
                errors.append(exc_type)
    return tuple(errors)


RETRYABLE_CONNECTION_ERRORS = _retryable_connection_errors()


class DatabaseConnectionError(Exception):
    """Custom exception for database connection issues"""
    pass

class DatabaseService:
    """
    Centralized database service with connection pooling and retry logic
    Reuses the shared engine from app.core.database to avoid duplicate connection pools
    """
    
    def __init__(self):
        # Reuse the shared engine instead of creating a new one
        self.engine = engine
        self.SessionLocal = SessionLocal
        logger.info("DatabaseService initialized - reusing shared database engine")
    
    def get_session(self) -> Generator[Session, None, None]:
        """
        Get database session with error handling
        
        Yields:
            SQLAlchemy session
            
        Raises:
            DatabaseConnectionError: If unable to get session
        """
        session = None
        try:
            session = self.SessionLocal()
            yield session
        except Exception as e:
            logger.error(f"Database session error: {str(e)}")
            if session:
                try:
                    session.rollback()
                except:
                    pass
            raise DatabaseConnectionError(f"Database session error: {str(e)}")
        finally:
            if session:
                try:
                    session.close()
                except Exception as e:
                    logger.warning(f"Error closing database session: {str(e)}")
    
    @contextmanager
    def get_connection_with_retry(self, max_retries: int = 3, retry_delay: float = 1.0):
        """
        Open and validate a database session, retrying connection failures only.

        Errors raised by statements in the caller's ``with`` block are allowed
        to propagate unchanged. Retrying after ``yield`` is invalid for a
        context manager and previously hid SQL errors behind
        ``generator didn't stop after throw()``.
        
        Args:
            max_retries: Maximum number of retry attempts
            retry_delay: Base delay between retries (will be exponential)
            
        Yields:
            Database session
            
        Raises:
            DatabaseConnectionError: If all retry attempts fail
        """
        session = None
        last_error = None

        for attempt in range(max_retries):
            try:
                session = self.SessionLocal()
                session.execute(text("SELECT 1")).scalar()
                break
            except RETRYABLE_CONNECTION_ERRORS as e:
                last_error = e
                logger.warning(f"Database connection attempt {attempt + 1}/{max_retries} failed: {str(e)}")
                if session:
                    try:
                        session.close()
                    except Exception as cleanup_error:
                        logger.warning(f"Error cleaning up failed connection: {cleanup_error}")
                    finally:
                        session = None

                if attempt == max_retries - 1:
                    logger.error(f"All {max_retries} database connection attempts failed")
                    raise DatabaseConnectionError(f"Database connection failed after {max_retries} attempts: {str(last_error)}")

                time.sleep(retry_delay * (2 ** attempt))

        try:
            yield session
        except Exception:
            if session:
                try:
                    session.rollback()
                except Exception as rollback_error:
                    logger.warning(f"Error rolling back database session: {rollback_error}")
            raise
        finally:
            if session:
                try:
                    session.close()
                except Exception as cleanup_error:
                    logger.warning(f"Error closing database session: {cleanup_error}")
    
    def execute_query(self, query: str, params: Dict[str, Any] = None, fetch_one: bool = True):
        """
        Execute a database query with retry logic
        
        Args:
            query: SQL query string
            params: Query parameters
            fetch_one: If True, fetch one result, else fetch all
            
        Returns:
            Query result
            
        Raises:
            DatabaseConnectionError: If query execution fails
        """
        with self.get_connection_with_retry() as session:
            try:
                result = session.execute(text(query), params or {})
                
                if fetch_one:
                    return result.fetchone()
                else:
                    return result.fetchall()
                    
            except Exception as e:
                logger.error(f"Query execution error: {str(e)}")
                raise DatabaseConnectionError(f"Query execution failed: {str(e)}")
    
    def execute_transaction(self, queries: list):
        """
        Execute multiple queries in a transaction
        
        Args:
            queries: List of (query, params) tuples
            
        Returns:
            List of results
            
        Raises:
            DatabaseConnectionError: If transaction fails
        """
        with self.get_connection_with_retry() as session:
            try:
                results = []
                
                for query, params in queries:
                    result = session.execute(text(query), params or {})
                    results.append(result)
                
                session.commit()
                return results
                
            except Exception as e:
                session.rollback()
                logger.error(f"Transaction error: {str(e)}")
                raise DatabaseConnectionError(f"Transaction failed: {str(e)}")
    
    def get_pool_status(self) -> Dict[str, Any]:
        """
        Get current connection pool status
        
        Returns:
            Dictionary with pool statistics
        """
        try:
            pool = self.engine.pool
            status = {
                "pool_size": pool.size(),
                "checked_in": pool.checkedin(),
                "checked_out": pool.checkedout(),
                "overflow": pool.overflow(),
                "pool_class": str(type(pool).__name__)
            }
            
            # Try to get invalidated count if available
            try:
                status["invalidated"] = pool.invalidated()
            except AttributeError:
                try:
                    status["invalid"] = len(getattr(pool, '_invalidated', []))
                except:
                    status["invalidated"] = "N/A"
            
            return status
            
        except Exception as e:
            logger.error(f"Error getting pool status: {str(e)}")
            return {
                "error": f"Could not get pool status: {str(e)}",
                "pool_class": "Unknown"
            }
    
    def health_check(self) -> Dict[str, Any]:
        """
        Perform database health check
        
        Returns:
            Health status dictionary
        """
        health = {
            "status": "healthy",
            "timestamp": time.time(),
            "pool_status": self.get_pool_status()
        }
        
        try:
            # Test basic connectivity
            with self.get_connection_with_retry(max_retries=1) as session:
                # Simple query test
                result = session.execute(text("SELECT 1 as test")).scalar()
                if result == 1:
                    health["connectivity"] = "ok"
                else:
                    health["connectivity"] = "failed"
                    health["status"] = "unhealthy"
                
                # Test query performance
                start_time = time.time()
                session.execute(text("SELECT version()")).scalar()
                query_time = time.time() - start_time
                health["query_time"] = f"{query_time:.3f}s"
                
                if query_time > 1.0:  # More than 1 second is concerning
                    health["query_performance"] = "slow"
                    health["status"] = "degraded"
                else:
                    health["query_performance"] = "ok"
                
        except Exception as e:
            health["status"] = "unhealthy"
            health["error"] = str(e)
            health["connectivity"] = "failed"
        
        return health
    
    def get_database_info(self) -> Dict[str, Any]:
        """
        Get database information and statistics
        
        Returns:
            Database information dictionary
        """
        try:
            with self.get_connection_with_retry() as session:
                info = {}
                
                # Database version
                version = session.execute(text("SELECT version()")).scalar()
                info["version"] = version
                
                # Database size
                size_query = """
                    SELECT 
                        pg_size_pretty(pg_database_size(current_database())) as size,
                        pg_database_size(current_database()) as size_bytes
                """
                size_result = session.execute(text(size_query)).fetchone()
                info["database_size"] = size_result[0] if size_result else "Unknown"
                
                # Table count
                table_count = session.execute(text("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")).scalar()
                info["table_count"] = table_count
                
                # Connection count
                conn_count = session.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()")).scalar()
                info["active_connections"] = conn_count
                
                return info
                
        except Exception as e:
            logger.error(f"Error getting database info: {str(e)}")
            return {"error": str(e)}


# Global database service instance
database_service = DatabaseService()


def with_database_retry(max_retries: int = 3, retry_delay: float = 1.0):
    """
    Decorator for database operations with retry logic
    
    Args:
        max_retries: Maximum number of retry attempts
        retry_delay: Base delay between retries
        
    Usage:
        @with_database_retry(max_retries=3)
        def get_user_data(user_id: int):
            with database_service.get_connection_with_retry() as session:
                return session.execute(...)
    """
    def decorator(func):
        def wrapper(*args, **kwargs):
            last_error = None
            
            for attempt in range(max_retries):
                try:
                    return func(*args, **kwargs)
                except DatabaseConnectionError as e:
                    last_error = e
                    if attempt == max_retries - 1:
                        raise
                    time.sleep(retry_delay * (2 ** attempt))
                except Exception as e:
                    # Don't retry on non-connection errors
                    raise
            
            raise last_error
        
        return wrapper
    return decorator 
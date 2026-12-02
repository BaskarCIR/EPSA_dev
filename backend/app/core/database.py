from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.declarative import declarative_base
from app.core.config import settings
from fastapi import HTTPException
import logging

logger = logging.getLogger(__name__)

# Create SQLAlchemy engine with optimized connection pool settings
# Reduced pool size to prevent excessive idle connections
engine = create_engine(
    settings.DATABASE_URL,
    # Connection Pool Settings
    pool_size=5,                     # Base pool size (reduced from 10)
    max_overflow=10,                 # Additional connections when pool is full (reduced from 20, total: 15 connections)
    pool_timeout=30,                 # Timeout waiting for connection (reduced from 60 seconds)
    pool_recycle=3600,              # Recycle connections every hour to prevent stale connections
    pool_pre_ping=True,             # Validate connections before use
    
    # Connection Settings
    connect_args={
        "connect_timeout": 10,       # Connection timeout in seconds
        "application_name": "EPSA_Backend",  # Identify connections in PostgreSQL
    },
    
    # Logging (for debugging)
    echo=False,                     # Set to True for SQL query logging in development
)

# Create SessionLocal class
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Create Base class
Base = declarative_base()

# Enhanced dependency to get DB session with better error handling
def get_db():
    db = None
    try:
        db = SessionLocal()
        yield db
    except HTTPException:
        # FastAPI throws exceptions raised by the route or a later dependency
        # (403, 404, 422...) into this generator. Re-raise them unchanged so
        # the endpoint's own status reaches the client instead of becoming a
        # 500 "Database connection error".
        if db:
            try:
                db.rollback()
            except Exception:
                pass
        raise
    except Exception as e:
        logger.error(f"Database session error: {str(e)}")
        if db:
            try:
                db.rollback()
            except:
                pass
        raise HTTPException(status_code=500, detail=f"Database connection error: {str(e)}")
    finally:
        if db:
            try:
                db.close()
            except Exception as e:
                logger.warning(f"Error closing database session: {str(e)}")

# Connection pool monitoring function
def get_pool_status():
    """Get current connection pool status for monitoring"""
    pool = engine.pool
    try:
        status = {
            "pool_size": pool.size(),
            "checked_in": pool.checkedin(),
            "checked_out": pool.checkedout(),
            "overflow": pool.overflow(),
        }
        
        # Try to get invalidated count if available
        try:
            status["invalidated"] = pool.invalidated()
        except AttributeError:
            # Method doesn't exist, check for alternative names
            try:
                status["invalid"] = len(getattr(pool, '_invalidated', []))
            except:
                status["invalidated"] = "N/A"
        
        return status
    except Exception as e:
        logger.error(f"Error getting pool status: {str(e)}")
        return {
            "error": f"Could not get pool status: {str(e)}",
            "pool_class": str(type(pool).__name__)
        } 
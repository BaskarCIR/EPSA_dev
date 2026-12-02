"""
Logging Service for EPSA Backend
Provides centralized logging configuration, structured logging, and performance monitoring
"""

import logging
import logging.handlers
import sys
import time
import json
from typing import Dict, Any, Optional
from datetime import datetime
from functools import wraps
import traceback
import os
from pathlib import Path
from app.core.config import settings
from app.services.email_service import EmailService
from fastapi import HTTPException

class StructuredFormatter(logging.Formatter):
    """
    Custom formatter for structured logging with JSON output
    """
    
    def format(self, record):
        # Create structured log entry
        log_entry = {
            "timestamp": datetime.utcnow().isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "module": record.module,
            "function": record.funcName,
            "line": record.lineno
        }
        
        # Add exception info if present
        if record.exc_info:
            log_entry["exception"] = {
                "type": record.exc_info[0].__name__,
                "message": str(record.exc_info[1]),
                "traceback": traceback.format_exception(*record.exc_info)
            }
        
        # Add extra fields if present
        if hasattr(record, 'extra_fields'):
            log_entry.update(record.extra_fields)
        
        # Add performance metrics if present
        if hasattr(record, 'performance_metrics'):
            log_entry["performance"] = record.performance_metrics
        
        return json.dumps(log_entry, default=str)

class PerformanceLogger:
    """
    Performance logging utility
    """
    
    def __init__(self, logger: logging.Logger):
        self.logger = logger
        self.start_time = None
        self.metrics = {}
    
    def start(self, operation: str):
        """Start timing an operation"""
        self.start_time = time.time()
        self.metrics = {"operation": operation}
        self.logger.debug(f"Started {operation}")
    
    def add_metric(self, key: str, value: Any):
        """Add a custom metric"""
        self.metrics[key] = value
    
    def end(self, success: bool = True, error: Optional[str] = None):
        """End timing and log performance metrics"""
        if self.start_time is None:
            return
        
        duration = time.time() - self.start_time
        self.metrics.update({
            "duration_ms": round(duration * 1000, 2),
            "success": success,
            "timestamp": datetime.utcnow().isoformat()
        })
        
        if error:
            self.metrics["error"] = error
        
        # Log with appropriate level
        if success:
            if duration > 5.0:  # More than 5 seconds
                self.logger.warning("Slow operation detected", extra={"performance_metrics": self.metrics})
            elif duration > 1.0:  # More than 1 second
                self.logger.info("Operation completed", extra={"performance_metrics": self.metrics})
            else:
                self.logger.debug("Operation completed", extra={"performance_metrics": self.metrics})
        else:
            self.logger.error("Operation failed", extra={"performance_metrics": self.metrics})

class LoggingService:
    """
    Centralized logging service with configuration and utilities
    """
    
    def __init__(self):
        self.loggers = {}
        # Simple in-memory throttle to avoid spamming email alerts
        self._last_alert_sent_at: Dict[str, float] = {}
        self._setup_logging()
    
    def _setup_logging(self):
        """Setup logging configuration"""
        
        # Configure root logger
        root_logger = logging.getLogger()
        root_logger.setLevel(logging.INFO)
        
        # Clear existing handlers
        root_logger.handlers.clear()
        
        # Console handler with structured formatting
        console_handler = logging.StreamHandler(sys.stdout)
        console_handler.setLevel(logging.INFO)
        console_formatter = StructuredFormatter()
        console_handler.setFormatter(console_formatter)
        root_logger.addHandler(console_handler)
       
        
        # Set specific logger levels
        logging.getLogger("uvicorn").setLevel(logging.WARNING)
        logging.getLogger("sqlalchemy").setLevel(logging.WARNING)
        logging.getLogger("redis").setLevel(logging.WARNING)
    
    def get_logger(self, name: str) -> logging.Logger:
        """
        Get a logger instance with performance logging capability
        
        Args:
            name: Logger name (usually __name__)
            
        Returns:
            Logger instance with performance logging
        """
        if name not in self.loggers:
            logger = logging.getLogger(name)
            logger.performance_logger = PerformanceLogger(logger)
            self.loggers[name] = logger
        
        return self.loggers[name]

    async def maybe_send_error_alert(self, subject: str, body_html: str, dedupe_key: str) -> None:
        """Send an email alert if enabled and not throttled.

        dedupe_key groups similar errors to throttle alert frequency.
        """
        try:
            if not settings.ERROR_ALERTS_ENABLED:
                return

            now = time.time()
            last_sent = self._last_alert_sent_at.get(dedupe_key, 0)
            if now - last_sent < settings.ERROR_ALERT_MIN_INTERVAL_SEC:
                return

            recipients = (settings.ERROR_ALERT_EMAILS or settings.ADMIN_EMAIL or "").split(",")
            recipients = [r.strip() for r in recipients if r.strip()]
            if not recipients:
                return

            # Fire and forget each email
            for to_email in recipients:
                await EmailService.send_email_async(
                    to_email=to_email,
                    subject=subject,
                    html_content=body_html,
                    plain_content=None,
                )

            self._last_alert_sent_at[dedupe_key] = now
        except Exception:
            # Never raise from alerting path
            pass
    
    def log_api_request(self, logger: logging.Logger, method: str, path: str, 
                       status_code: int, duration: float, user_id: Optional[str] = None,
                       extra_fields: Optional[Dict[str, Any]] = None):
        """
        Log API request with structured data
        
        Args:
            logger: Logger instance
            method: HTTP method
            path: Request path
            status_code: HTTP status code
            duration: Request duration in seconds
            user_id: Optional user ID
            extra_fields: Additional fields to log
        """
        log_data = {
            "type": "api_request",
            "method": method,
            "path": path,
            "status_code": status_code,
            "duration_ms": round(duration * 1000, 2),
            "user_id": user_id
        }
        
        if extra_fields:
            log_data.update(extra_fields)
        
        # Determine log level based on status code and duration
        if status_code >= 500:
            logger.error("API request failed", extra={"extra_fields": log_data})
            # Prepare and send alert (async best-effort)
            try:
                import asyncio
                error_msg = json.dumps(log_data)
                subject = f"[EPSA] 5xx API error {status_code} - {path}"
                body_html = f"""
                <h3>EPSA Backend Error</h3>
                <p><b>Time (UTC):</b> {datetime.utcnow().isoformat()}</p>
                <pre>{error_msg}</pre>
                """
                dedupe_key = f"api:{path}:{status_code}"
                # If we have a running loop, schedule; else, create a task soon after
                loop = None
                try:
                    loop = asyncio.get_running_loop()
                except RuntimeError:
                    loop = None
                if loop and not loop.is_closed():
                    loop.create_task(self.maybe_send_error_alert(subject, body_html, dedupe_key))
            except Exception:
                pass
        elif status_code >= 400:
            logger.warning("API request error", extra={"extra_fields": log_data})
        elif duration > 5.0:
            logger.warning("Slow API request", extra={"extra_fields": log_data})
        else:
            logger.info("API request completed", extra={"extra_fields": log_data})
    
    def log_database_operation(self, logger: logging.Logger, operation: str, 
                              table: str, duration: float, success: bool,
                              error: Optional[str] = None, extra_fields: Optional[Dict[str, Any]] = None):
        """
        Log database operation with structured data
        
        Args:
            logger: Logger instance
            operation: Database operation (SELECT, INSERT, etc.)
            table: Table name
            duration: Operation duration in seconds
            success: Whether operation was successful
            error: Error message if failed
            extra_fields: Additional fields to log
        """
        log_data = {
            "type": "database_operation",
            "operation": operation,
            "table": table,
            "duration_ms": round(duration * 1000, 2),
            "success": success
        }
        
        if error:
            log_data["error"] = error
        
        if extra_fields:
            log_data.update(extra_fields)
        
        if success:
            if duration > 1.0:
                logger.warning("Slow database operation", extra={"extra_fields": log_data})
            else:
                logger.debug("Database operation completed", extra={"extra_fields": log_data})
        else:
            logger.error("Database operation failed", extra={"extra_fields": log_data})
            # Best-effort alert for DB failures
            try:
                import asyncio
                error_msg = json.dumps(log_data)
                subject = f"[EPSA] Database operation failed - {operation} on {table}"
                body_html = f"""
                <h3>EPSA Backend DB Error</h3>
                <p><b>Time (UTC):</b> {datetime.utcnow().isoformat()}</p>
                <pre>{error_msg}</pre>
                """
                dedupe_key = f"db:{operation}:{table}"
                loop = None
                try:
                    loop = asyncio.get_running_loop()
                except RuntimeError:
                    loop = None
                if loop and not loop.is_closed():
                    loop.create_task(self.maybe_send_error_alert(subject, body_html, dedupe_key))
            except Exception:
                pass
    
    def log_cache_operation(self, logger: logging.Logger, operation: str, 
                           key: str, hit: bool, duration: float,
                           extra_fields: Optional[Dict[str, Any]] = None):
        """
        Log cache operation with structured data
        
        Args:
            logger: Logger instance
            operation: Cache operation (GET, SET, DELETE)
            key: Cache key
            hit: Whether it was a cache hit
            duration: Operation duration in seconds
            extra_fields: Additional fields to log
        """
        log_data = {
            "type": "cache_operation",
            "operation": operation,
            "key": key,
            "hit": hit,
            "duration_ms": round(duration * 1000, 2)
        }
        
        if extra_fields:
            log_data.update(extra_fields)
        
        if duration > 0.1:  # More than 100ms
            logger.warning("Slow cache operation", extra={"extra_fields": log_data})
        else:
            logger.debug("Cache operation completed", extra={"extra_fields": log_data})
    
    def log_external_api_call(self, logger: logging.Logger, service: str, 
                             endpoint: str, method: str, status_code: int,
                             duration: float, success: bool,
                             error: Optional[str] = None, extra_fields: Optional[Dict[str, Any]] = None):
        """
        Log external API call with structured data
        
        Args:
            logger: Logger instance
            service: External service name
            endpoint: API endpoint
            method: HTTP method
            status_code: HTTP status code
            duration: Call duration in seconds
            success: Whether call was successful
            error: Error message if failed
            extra_fields: Additional fields to log
        """
        log_data = {
            "type": "external_api_call",
            "service": service,
            "endpoint": endpoint,
            "method": method,
            "status_code": status_code,
            "duration_ms": round(duration * 1000, 2),
            "success": success
        }
        
        if error:
            log_data["error"] = error
        
        if extra_fields:
            log_data.update(extra_fields)
        
        if success:
            if duration > 10.0:
                logger.warning("Slow external API call", extra={"extra_fields": log_data})
            else:
                logger.info("External API call completed", extra={"extra_fields": log_data})
        else:
            logger.error("External API call failed", extra={"extra_fields": log_data})
            # Best-effort alert for external API failures
            try:
                import asyncio
                error_msg = json.dumps(log_data)
                subject = f"[EPSA] External API failed - {service} {method} {endpoint} ({status_code})"
                body_html = f"""
                <h3>EPSA Backend External API Error</h3>
                <p><b>Time (UTC):</b> {datetime.utcnow().isoformat()}</p>
                <pre>{error_msg}</pre>
                """
                dedupe_key = f"ext:{service}:{endpoint}:{status_code}"
                loop = None
                try:
                    loop = asyncio.get_running_loop()
                except RuntimeError:
                    loop = None
                if loop and not loop.is_closed():
                    loop.create_task(self.maybe_send_error_alert(subject, body_html, dedupe_key))
            except Exception:
                pass

# Global logging service instance
logging_service = LoggingService()

def get_logger(name: str) -> logging.Logger:
    """
    Get a logger instance with performance logging capability
    
    Args:
        name: Logger name (usually __name__)
        
    Returns:
        Logger instance with performance logging
    """
    return logging_service.get_logger(name)

def log_performance(operation: str):
    """
    Decorator to log function performance
    
    Args:
        operation: Operation name for logging
        
    Usage:
        @log_performance("database_query")
        def get_user_data(user_id: int):
            return fetch_user_from_db(user_id)
    """
    def decorator(func):
        @wraps(func)
        async def async_wrapper(*args, **kwargs):
            logger = get_logger(func.__module__)
            perf_logger = logger.performance_logger
            
            perf_logger.start(operation)
            try:
                result = await func(*args, **kwargs)
                perf_logger.end(success=True)
                return result
            except Exception as e:
                perf_logger.end(success=False, error=str(e))
                raise
        
        @wraps(func)
        def sync_wrapper(*args, **kwargs):
            logger = get_logger(func.__module__)
            perf_logger = logger.performance_logger
            
            perf_logger.start(operation)
            try:
                result = func(*args, **kwargs)
                perf_logger.end(success=True)
                return result
            except Exception as e:
                perf_logger.end(success=False, error=str(e))
                raise
        
        # Return appropriate wrapper based on function type
        import inspect
        if inspect.iscoroutinefunction(func):
            return async_wrapper
        else:
            return sync_wrapper
    
    return decorator

def log_api_request(method: str, path: str, user_id: Optional[str] = None):
    """
    Decorator to log API requests with performance metrics
    
    Args:
        method: HTTP method
        path: Request path
        user_id: Optional user ID
        
    Usage:
        @log_api_request("GET", "/api/users/{user_id}")
        async def get_user(user_id: int):
            return fetch_user(user_id)
    """
    def decorator(func):
        @wraps(func)
        async def async_wrapper(*args, **kwargs):
            logger = get_logger(func.__module__)
            start_time = time.time()
            
            try:
                result = await func(*args, **kwargs)
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, 200, duration, user_id
                )
                return result
            except HTTPException as e:
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, e.status_code, duration, user_id,
                    {"error": str(e.detail)}
                )
                raise
            except Exception as e:
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, 500, duration, user_id,
                    {"error": str(e)}
                )
                raise
        
        @wraps(func)
        def sync_wrapper(*args, **kwargs):
            logger = get_logger(func.__module__)
            start_time = time.time()
            
            try:
                result = func(*args, **kwargs)
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, 200, duration, user_id
                )
                return result
            except HTTPException as e:
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, e.status_code, duration, user_id,
                    {"error": str(e.detail)}
                )
                raise
            except Exception as e:
                duration = time.time() - start_time
                logging_service.log_api_request(
                    logger, method, path, 500, duration, user_id,
                    {"error": str(e)}
                )
                raise
        
        # Return appropriate wrapper based on function type
        import inspect
        if inspect.iscoroutinefunction(func):
            return async_wrapper
        else:
            return sync_wrapper
    
    return decorator 
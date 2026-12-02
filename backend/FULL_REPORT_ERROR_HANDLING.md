# Full Report Data API - Executive Summary Error Handling

## Overview

The Full Report Data API has been updated to properly handle the unified response structure from the Executive Summary API. This ensures that error messages from the executive summary are properly captured and sent to the frontend via Server-Sent Events (SSE).

## Changes Made


### 2. Updated Process Task Function

The `process_task` function now properly handles the unified response structure from the executive summary API:

```python
# Handle unified response structure from executive summary API
if task_name == 'executive_summary' and hasattr(result, 'success'):
    # This is an ApiResponse object from the unified response structure
    if result.success:
        # Success case - extract the data
        logger.info(f"Executive summary task completed successfully: {result.message}")
        return (task_name, {
            'result': serialize_response(result.data) if result.data else None,
            'timing': {
                'time_taken': time_taken,
                'status': 'completed',
                'priority': task_info['metadata']['priority'],
                'expected_duration': task_info['metadata']['avg_duration']
            }
        })
    else:
        # Error case - return error information
        logger.warning(f"Executive summary task failed: {result.message} (Error Code: {getattr(result, 'error_code', 'N/A')})")
        return (task_name, {
            'result': None,
            'timing': {
                'time_taken': time_taken,
                'status': 'failed',
                'error': result.message,
                'error_code': getattr(result, 'error_code', None),
                'priority': task_info['metadata']['priority']
            }
        })
```

### 3. Enhanced Error Event Structure

Error events now include the `error_code` field for better frontend handling:

```python
error_data = {
    'type': 'section_error',
    'section': task_name,
    'error': error_message,
    'error_code': error_code,  # ✅ Added error code
    'completed': completed_tasks,
    'total': total_tasks,
    'timing': task_data['timing']
}
```

## Example SSE Events

### Successful Executive Summary

```json
{
    "type": "section_complete",
    "section": "executive_summary",
    "data": {
        "state_code": "CA",
        "quick_facts": [...],
        "energy_indicators": [...],
        "overview": "California is a national leader...",
        "power_mix": {...},
        "operational_capacity": {...}
    },
    "completed": 1,
    "total": 15,
    "timing": {
        "time_taken": 1.5,
        "status": "completed",
        "priority": 1,
        "expected_duration": 2.0
    }
}
```

### Executive Summary Error

```json
{
    "type": "section_error",
    "section": "executive_summary",
    "error": "State 'XX' is not found",
    "error_code": null,
    "completed": 1,
    "total": 15,
    "timing": {
        "time_taken": 0.8,
        "status": "failed",
        "error": "State 'XX' is not found",
        "error_code": null,
        "priority": 1
    }
}
```

### Invalid State Code Error

```json
{
    "type": "section_error",
    "section": "executive_summary",
    "error": "State code is required",
    "error_code": "INVALID_STATE_CODE",
    "completed": 1,
    "total": 15,
    "timing": {
        "time_taken": 0.2,
        "status": "failed",
        "error": "State code is required",
        "error_code": "INVALID_STATE_CODE",
        "priority": 1
    }
}
```

## Frontend Handling

### JavaScript/TypeScript Example

```typescript
interface SSEEvent {
    type: 'status' | 'section_complete' | 'section_error' | 'completion_summary' | 'error';
    section?: string;
    data?: any;
    error?: string;
    error_code?: string;
    completed?: number;
    total?: number;
    timing?: any;
}

const eventSource = new EventSource('/api/v1/full-report-data/stream');

eventSource.onmessage = function(event) {
    const data: SSEEvent = JSON.parse(event.data);
    
    switch (data.type) {
        case 'section_complete':
            if (data.section === 'executive_summary') {
                console.log('Executive summary completed:', data.data);
                displayExecutiveSummary(data.data);
            }
            break;
            
        case 'section_error':
            if (data.section === 'executive_summary') {
                console.error('Executive summary failed:', data.error);
                console.error('Error code:', data.error_code);
                
                // Handle specific error codes
                switch (data.error_code) {
                    case 'INVALID_STATE_CODE':
                        showUserMessage('Please provide a valid state code');
                        break;
                    case 'HTTP_ERROR':
                        showUserMessage('Network error occurred');
                        break;
                    default:
                        showUserMessage(data.error || 'Executive summary failed');
                }
            }
            break;
            
        case 'completion_summary':
            console.log('All tasks completed');
            console.log('Failed tasks:', data.failed_tasks);
            break;
    }
};
```

### React Example

```jsx
import React, { useEffect, useState } from 'react';

function FullReportComponent({ projectId, geojson, stateCode }) {
    const [progress, setProgress] = useState(0);
    const [errors, setErrors] = useState([]);
    const [data, setData] = useState({});

    useEffect(() => {
        const eventSource = new EventSource('/api/v1/full-report-data/stream', {
            method: 'POST',
            body: JSON.stringify({
                project_id: projectId,
                geojson: geojson,
                state_code: stateCode
            })
        });

        eventSource.onmessage = (event) => {
            const data = JSON.parse(event.data);
            
            switch (data.type) {
                case 'section_complete':
                    setData(prev => ({ ...prev, [data.section]: data.data }));
                    setProgress(data.completed / data.total * 100);
                    break;
                    
                case 'section_error':
                    setErrors(prev => [...prev, {
                        section: data.section,
                        error: data.error,
                        error_code: data.error_code
                    }]);
                    setProgress(data.completed / data.total * 100);
                    break;
                    
                case 'completion_summary':
                    eventSource.close();
                    break;
            }
        };

        return () => eventSource.close();
    }, [projectId, geojson, stateCode]);

    return (
        <div>
            <div>Progress: {progress.toFixed(1)}%</div>
            
            {errors.length > 0 && (
                <div className="errors">
                    <h3>Errors:</h3>
                    {errors.map((error, index) => (
                        <div key={index} className="error">
                            <strong>{error.section}:</strong> {error.error}
                            {error.error_code && <span> (Code: {error.error_code})</span>}
                        </div>
                    ))}
                </div>
            )}
            
            {data.executive_summary && (
                <div className="executive-summary">
                    <h3>Executive Summary</h3>
                    <p>{data.executive_summary.overview}</p>
                </div>
            )}
        </div>
    );
}
```

## Benefits

1. **Proper Error Propagation**: Executive summary errors are now properly captured and sent to the frontend
2. **Structured Error Information**: Error codes and messages are included for better error handling
3. **Consistent Response Format**: All tasks now follow the same error handling pattern
4. **Better Logging**: Added logging for debugging and monitoring
5. **Frontend Flexibility**: Frontend can handle different types of errors appropriately

## Error Codes Reference

| Error Code | Description | Example |
|------------|-------------|---------|
| `INVALID_STATE_CODE` | Invalid or missing state code | "State code is required" |
| `HTTP_ERROR` | General HTTP error | Network or server errors |
| `null` | No specific error code | "State 'XX' is not found" |

The frontend can now properly handle executive summary errors and provide appropriate user feedback based on the error type and message. 
# Unified Response Structure for Executive Summary API

## Overview

The Executive Summary API now uses a unified response structure across all endpoints. This ensures consistent frontend handling and makes it easy to distinguish between successful responses and errors.

## Response Structure

All API responses follow this structure:

```json
{
    "success": boolean,
    "message": string,
    "data": object | null,
    "status_code": number,
    "error_code": string | null
}
```

### Fields Explanation

- **success**: `true` for successful requests, `false` for errors
- **message**: Human-readable message describing the result
- **data**: The actual response data (null for errors)
- **status_code**: HTTP status code
- **error_code**: Optional error code for programmatic error handling

## Example Responses

### 1. Successful Executive Summary Request

**Request:**
```
GET /api/v1/executive-summary/executive-summary/CA
```

**Response:**
```json
{
    "success": true,
    "message": "Success",
    "data": {
        "state_code": "CA",
        "quick_facts": [
            "California leads the nation in solar energy production",
            "Over 1.3 million solar installations statewide"
        ],
        "energy_indicators": [
            {
                "name": "Solar Capacity",
                "value": "37,086 MW",
                "unit": "MW"
            }
        ],
        "overview": "California is a national leader in renewable energy...",
        "power_mix": {
            "solar": 15.2,
            "wind": 8.1,
            "hydro": 12.3
        },
        "operational_capacity": {
            "total": 78,000,
            "renewable": 45,000
        }
    },
    "status_code": 200,
    "error_code": null
}
```

### 2. State Not Found Error

**Request:**
```
GET /api/v1/executive-summary/executive-summary/XX
```

**Response:**
```json
{
    "success": false,
    "message": "State 'XX' is not found",
    "data": null,
    "status_code": 404,
    "error_code": null
}
```

### 3. Invalid State Code Error

**Request:**
```
GET /api/v1/executive-summary/executive-summary/
```

**Response:**
```json
{
    "success": false,
    "message": "State code is required",
    "data": null,
    "status_code": 400,
    "error_code": "INVALID_STATE_CODE"
}
```

### 4. Cache Clear Success

**Request:**
```
DELETE /api/v1/executive-summary/cache/executive-summary/CA
```

**Response:**
```json
{
    "success": true,
    "message": "Cache cleared for state: CA",
    "data": {
        "state_code": "CA",
        "cache_cleared": true
    },
    "status_code": 200,
    "error_code": null
}
```

### 5. Health Check Response

**Request:**
```
GET /api/v1/executive-summary/health
```

**Response:**
```json
{
    "success": true,
    "message": "Health check completed",
    "data": {
        "service": "executive_summary",
        "status": "healthy",
        "database": {
            "status": "healthy",
            "connection": "active"
        },
        "cache": {
            "status": "healthy",
            "connection": "active"
        }
    },
    "status_code": 200,
    "error_code": null
}
```

## Frontend Handling Examples

### JavaScript/TypeScript Example

```typescript
interface ApiResponse<T = any> {
    success: boolean;
    message: string;
    data: T | null;
    status_code: number;
    error_code?: string;
}

async function fetchExecutiveSummary(stateCode: string): Promise<ApiResponse> {
    try {
        const response = await fetch(`/api/v1/executive-summary/executive-summary/${stateCode}`);
        const result: ApiResponse = await response.json();
        
        if (result.success) {
            // Handle successful response
            console.log('Success:', result.message);
            console.log('Data:', result.data);
            return result;
        } else {
            // Handle error response
            console.error('Error:', result.message);
            console.error('Error Code:', result.error_code);
            
            // You can handle different error codes differently
            switch (result.error_code) {
                case 'INVALID_STATE_CODE':
                    showUserMessage('Please enter a valid state code');
                    break;
                case 'HTTP_ERROR':
                    showUserMessage('Network error occurred');
                    break;
                default:
                    showUserMessage(result.message);
            }
            
            return result;
        }
    } catch (error) {
        console.error('Network error:', error);
        throw error;
    }
}

// Usage
const result = await fetchExecutiveSummary('CA');
if (result.success) {
    // Display the executive summary data
    displayExecutiveSummary(result.data);
} else {
    // Handle error (already handled in the function above)
}
```

### React Example

```jsx
import React, { useState, useEffect } from 'react';

function ExecutiveSummaryComponent({ stateCode }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        async function fetchData() {
            try {
                setLoading(true);
                const response = await fetch(`/api/v1/executive-summary/executive-summary/${stateCode}`);
                const result = await response.json();
                
                if (result.success) {
                    setData(result.data);
                    setError(null);
                } else {
                    setError({
                        message: result.message,
                        code: result.error_code
                    });
                    setData(null);
                }
            } catch (err) {
                setError({
                    message: 'Network error occurred',
                    code: 'NETWORK_ERROR'
                });
            } finally {
                setLoading(false);
            }
        }
        
        fetchData();
    }, [stateCode]);

    if (loading) return <div>Loading...</div>;
    
    if (error) {
        return (
            <div className="error">
                <h3>Error</h3>
                <p>{error.message}</p>
                {error.code && <p>Error Code: {error.code}</p>}
            </div>
        );
    }
    
    if (!data) return <div>No data available</div>;
    
    return (
        <div className="executive-summary">
            <h2>Executive Summary for {data.state_code}</h2>
            <p>{data.overview}</p>
            {/* Render other data fields */}
        </div>
    );
}
```

## Error Codes Reference

| Error Code | Description | HTTP Status |
|------------|-------------|-------------|
| `INVALID_STATE_CODE` | Invalid or missing state code | 400 |
| `HTTP_ERROR` | General HTTP error | Various |
| `CACHE_CLEAR_ERROR` | Error clearing cache | 500 |
| `STATES_CACHE_CLEAR_ERROR` | Error clearing states cache | 500 |
| `HEALTH_CHECK_FAILED` | Health check failed | 503 |

## Benefits

1. **Consistent Frontend Handling**: All responses follow the same structure
2. **Easy Error Detection**: Check `success` boolean to determine if request succeeded
3. **Programmatic Error Handling**: Use `error_code` for specific error handling
4. **Human-Readable Messages**: `message` field provides user-friendly descriptions
5. **Type Safety**: Pydantic models ensure response structure consistency
6. **Better UX**: Frontend can provide appropriate feedback based on response type 
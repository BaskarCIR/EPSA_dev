# NREL API System Size Limit Solution

## Problem Description

The NREL PVWatts API has a documented limit of 500,000 kW (500 MW) for system capacity. When attempting to analyze PV systems larger than 500 MW, the API returns a 422 Unprocessable Entity error with the message "System size exceeds allowable maximum".

This issue affects the Energy Yield Analysis functionality, which depends on PV System Design and Equipment data.

## Solution Overview

The solution implements automatic system splitting for large PV systems that exceed the 500 MW limit. When a system is too large, it is automatically split into smaller chunks, each processed separately by the NREL API, and then the results are merged back together.

## Implementation Details

### Key Components

1. **System Size Detection**: Automatically detects when a system exceeds 500 MW
2. **Chunk Calculation**: Calculates optimal chunk sizes and number of chunks needed
3. **Parallel Processing**: Processes all chunks concurrently using `asyncio.gather()`
4. **Result Merging**: Combines results from all chunks into a single response
5. **Error Handling**: Comprehensive error handling for API failures and edge cases

### Code Location

The solution is implemented in `app/api/v1/endpoints/geoprocessing.py` in the `calculate_energy_yield` function.

### Core Functions

#### `call_nrel_api_with_splitting()`
- Main orchestrator function
- Determines if splitting is needed
- Manages chunk creation and parallel processing
- Calls result merging function

#### `call_nrel_api_single()`
- Handles individual API calls to NREL
- Includes SSL error handling and retry logic
- Specific handling for 422 errors

#### `merge_nrel_results()`
- Combines results from multiple API calls
- Sums annual energy and monthly production data
- Calculates weighted average capacity factor
- Preserves station information from first chunk

### Algorithm Flow

1. **Input**: System capacity in kW
2. **Check Limit**: If ≤ 500,000 kW, process normally
3. **Split System**: If > 500,000 kW:
   - Calculate number of chunks: `ceil(system_capacity / 500000)`
   - Calculate chunk size: `system_capacity / num_chunks`
4. **Parallel Processing**: Make concurrent API calls for all chunks
5. **Merge Results**: Combine all chunk results into single response
6. **Return**: Unified energy yield analysis

## Example Scenarios

### Scenario 1: Small System (400 MW)
- **System Size**: 400,000 kW
- **Action**: Process normally (no splitting)
- **Result**: Single API call

### Scenario 2: Large System (800 MW)
- **System Size**: 800,000 kW
- **Chunks**: 2 chunks of 400,000 kW each
- **Processing**: 2 parallel API calls
- **Result**: Merged response with doubled energy values

### Scenario 3: Very Large System (1.5 GW)
- **System Size**: 1,500,000 kW
- **Chunks**: 4 chunks of 375,000 kW each
- **Processing**: 4 parallel API calls
- **Result**: Merged response with 4x energy values

## Error Handling

### 422 Error Handling
- Specific detection of 422 status codes
- Clear error messages indicating system size limit exceeded
- Automatic fallback to splitting logic

### API Error Propagation
- Errors from any chunk are propagated to the main response
- Detailed logging of which chunk failed
- Graceful failure with meaningful error messages

### Network and SSL Issues
- SSL verification fallback for connection issues
- Timeout handling (30 seconds per request)
- Retry logic for transient failures

## Performance Considerations

### Parallel Processing
- All chunks are processed concurrently using `asyncio.gather()`
- Reduces total processing time for large systems
- Maintains responsiveness for user requests

### Memory Usage
- Results are merged incrementally to minimize memory footprint
- No unnecessary data duplication during processing

### API Rate Limiting
- Concurrent requests may hit NREL API rate limits
- Consider implementing request throttling if needed
- Monitor API usage patterns

## Testing

The solution has been tested with various system sizes:

- ✅ Small systems (≤ 500 MW): Process normally
- ✅ Large systems (500-1000 MW): Split into 2 chunks
- ✅ Very large systems (> 1000 MW): Split into multiple chunks
- ✅ Error handling: Proper error propagation
- ✅ Result merging: Accurate combination of chunk results

## Configuration

### Constants
```python
MAX_SYSTEM_CAPACITY_KW = 500000  # 500 MW limit
```

### API Parameters
- All original PVWatts parameters are preserved
- Only `system_capacity` is modified for chunks
- Other parameters (location, tilt, losses, etc.) remain constant

## Monitoring and Logging

### Log Messages
- System size detection and splitting decisions
- Number of chunks and chunk sizes
- Successful merging operations
- Error details for failed chunks

### Example Log Output
```
INFO: System capacity 800.0 MW exceeds NREL API limits, splitting into chunks
INFO: Splitting into 2 chunks of 400.0 MW each
INFO: Successfully merged 2 NREL API chunks into single result
```

## Future Enhancements

### Potential Improvements
1. **Dynamic Chunk Sizing**: Optimize chunk sizes based on API performance
2. **Caching**: Cache results for repeated calculations
3. **Progressive Loading**: Stream partial results to frontend
4. **Fallback Strategies**: Alternative calculation methods for very large systems

### Monitoring
1. **API Usage Tracking**: Monitor NREL API usage patterns
2. **Performance Metrics**: Track processing times for different system sizes
3. **Error Rate Monitoring**: Track 422 errors and splitting frequency

## Compatibility

### Backward Compatibility
- ✅ Existing small systems continue to work unchanged
- ✅ API response format remains identical
- ✅ No changes required for frontend integration

### API Version Compatibility
- ✅ Compatible with NREL PVWatts v8 API
- ✅ Maintains all existing parameter support
- ✅ Preserves all response fields

## Security Considerations

### API Key Management
- Uses existing NREL API key
- No additional security implications
- API key remains secure in backend

### Data Privacy
- No additional data transmission
- All processing remains within the application
- No external data storage for chunks

## Conclusion

This solution effectively resolves the NREL API system size limitation by implementing intelligent system splitting and result merging. The implementation is robust, performant, and maintains full backward compatibility while enabling analysis of arbitrarily large PV systems.

The solution automatically handles the complexity of splitting and merging, providing a seamless experience for users regardless of system size.
# AOI Firebase Sync Documentation

## Overview

The AOI (Area of Interest) Firebase Sync feature enables project-specific storage and synchronization of AOI features with Firebase Firestore. AOI features are stored directly within the existing project documents as an `aoiFeatures` array field, keeping all project-related data together in a single document. This allows users to switch between projects and have their AOI data automatically sync and load for each specific project.

## Features

### 🔄 **Project-Specific AOI Storage**
- Each project maintains its own set of AOI features within the project document
- Features are isolated by project ID and user ID
- No cross-contamination between different projects
- Efficient storage using existing project document structure
- Single read/write operations per project

### 🔒 **User Authentication & Security**
- AOI features are tied to authenticated users
- Users can only access their own AOI features
- Firestore security rules ensure data isolation

### 💾 **Automatic Migration**
- Existing localStorage AOI data is automatically migrated to Firebase when a project is loaded
- Seamless transition from local storage to cloud storage
- Data is preserved during migration

### 🌐 **Offline Support with Fallback**
- When offline or unauthenticated, the system falls back to localStorage
- Graceful degradation ensures functionality even without Firebase connectivity
- Automatic sync when connection is restored

## Architecture

### Data Structure

#### Firebase Collection: `projects`
AOI features are now stored directly within the existing project documents as an `aoiFeatures` array field:

```typescript
interface ProjectDocument {
  projectName: string;
  projectType: 'solar' | 'wind';
  userId: string;
  createdAt: ServerTimestamp;
  updatedAt: ServerTimestamp;
  projectCoordinates?: number[];
  projectLocation?: string;
  aoiFeatures?: AOIFeature[]; // Array of AOI features
}
```

#### AOI Feature Structure
```typescript
interface AOIFeature extends Feature {
  id: string;
  properties: {
    name: string;
    source: 'upload' | 'draw' | 'parcel';
    uploadedAt?: string;
    drawnAt?: string;
    fileName?: string;
    visible: boolean;
    fillColor: string;
    fillOpacity: number;
    strokeColor: string;
    strokeWidth: number;
    projectId?: string; // Added for project-specific storage
    userId?: string; // Added for user-specific storage
    [key: string]: any;
  };
}
```

## Key Functions

### Project Management
- `setCurrentProjectId(projectId: string | null)` - Sets the active project context
- `getCurrentProjectId()` - Gets the current project ID
- `switchAOIProject(projectId, map)` - Handles project switching
- `initializeAOIForProject(projectId, map)` - Initializes AOI for a specific project
- `clearAOIProject()` - Clears project context

### Firebase Operations
- `getAOIFeaturesFromFirebase(projectId)` - Fetches features from project document
- `saveAOIFeatureToFirebase(feature, projectId)` - Adds feature to project document
- `updateAOIFeatureInFirebase(id, updates, projectId)` - Updates feature in project document
- `removeAOIFeatureFromFirebase(id, projectId)` - Removes feature from project document
- `clearAllAOIFeaturesFromFirebase(projectId)` - Clears all features from project document

### Universal Wrapper Functions
- `getAOIFeatures(projectId?)` - Gets features (Firebase or localStorage)
- `addAOIFeature(feature, projectId?)` - Adds a feature (Firebase or localStorage)
- `updateAOIFeature(id, updates, projectId?)` - Updates a feature
- `removeAOIFeature(id, projectId?)` - Removes a feature
- `clearAllAOIFeatures(projectId?)` - Clears all features

### Migration
- `migrateLocalStorageToFirebase(projectId)` - Migrates local data to Firebase

## Usage Examples

### Basic Project Switching
```typescript
import { switchAOIProject } from '@/utils/aoiProjectSync';

// When user switches to a different project
await switchAOIProject('project-123', mapInstance);
```

### Adding AOI Features
```typescript
import { addAOIFeature } from '@/utils/fileUploadHandler';

// Add a feature to the current project
const feature: AOIFeature = {
  id: crypto.randomUUID(),
  type: 'Feature',
  geometry: { ... },
  properties: {
    name: 'My AOI',
    source: 'draw',
    visible: true,
    fillColor: '#FF0000',
    fillOpacity: 0.3,
    strokeColor: '#FF0000',
    strokeWidth: 2
  }
};

await addAOIFeature(feature);
```

### Project Initialization
```typescript
import { initializeAOIForProject } from '@/utils/aoiProjectSync';

// Initialize AOI when a project is loaded
useEffect(() => {
  if (projectId && mapInstance) {
    initializeAOIForProject(projectId, mapInstance);
  }
}, [projectId, mapInstance]);
```

## Integration Points

### MapPage Component
The MapPage component has been updated to:
1. **Project Loading**: Automatically initialize AOI when a project is loaded
2. **Project Creation**: Set up AOI context for new projects
3. **Project Updates**: Refresh AOI layers when project details change
4. **Cleanup**: Clear AOI context when component unmounts

### File Upload Handler
The file upload handler now:
1. **Async Operations**: All AOI operations are now asynchronous
2. **Project Context**: Uses current project ID for all operations
3. **Firebase First**: Attempts Firebase operations before falling back to localStorage

## Error Handling

### Connection Issues
- Automatic fallback to localStorage when Firebase is unavailable
- Graceful error logging without breaking functionality
- Retry mechanisms for transient failures

### Authentication Issues
- Falls back to localStorage when user is not authenticated
- Clear error messages for authentication-related issues
- Seamless transition when user logs in

### Data Integrity
- Validation of project ownership before operations
- Atomic operations using Firestore batches
- Rollback capabilities for failed operations

## Performance Considerations

### Batching
- Multiple AOI operations are batched together
- Reduced number of Firestore read/write operations
- Optimized for bulk uploads and updates

### Caching
- Local caching of frequently accessed AOI features
- Reduced Firebase calls for repeated operations
- Smart cache invalidation on project switches

### Lazy Loading
- AOI features are loaded only when needed
- Progressive loading for large datasets
- Pagination support for projects with many features

## Security

### Firestore Rules
Recommended Firestore security rules for projects:
```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /projects/{projectId} {
      allow read, write: if request.auth != null 
        && request.auth.uid == resource.data.userId;
      allow create: if request.auth != null 
        && request.auth.uid == request.resource.data.userId;
    }
  }
}
```

### Data Validation
- Server-side validation of all AOI data
- Type checking for feature properties
- Sanitization of user inputs

## Monitoring & Analytics

### Logging
- Comprehensive logging of all AOI operations
- Error tracking and reporting
- Performance metrics collection

### Usage Analytics
- Track AOI feature usage patterns
- Monitor project switching frequency
- Identify performance bottlenecks

## Future Enhancements

### Real-time Collaboration
- Multiple users working on the same project
- Real-time updates of AOI features
- Conflict resolution mechanisms

### Advanced Synchronization
- Offline queue for pending operations
- Smart merge of conflicting changes
- Version history for AOI features

### Performance Optimizations
- WebWorker support for heavy operations
- IndexedDB for local caching
- CDN distribution for static assets

## Troubleshooting

### Common Issues

#### AOI Features Not Loading
1. Check user authentication status
2. Verify project ID is set correctly
3. Check Firebase connectivity
4. Look for console errors

#### Data Not Syncing
1. Verify Firestore security rules
2. Check user permissions
3. Monitor network requests
4. Verify project context

#### Performance Issues
1. Check batch sizes for bulk operations
2. Monitor Firestore usage quotas
3. Optimize query patterns
4. Use pagination for large datasets

### Debug Commands
```typescript
// Get current project context
console.log('Current Project:', getCurrentProjectId());

// Get AOI features count
const count = await getCurrentProjectAOICount();
console.log('AOI Features Count:', count);

// Force migration
await migrateLocalStorageToFirebase('project-id');
```

## Support

For issues, questions, or feature requests related to AOI Firebase Sync, please:
1. Check the console for error messages
2. Verify your Firebase configuration
3. Review Firestore security rules
4. Contact the development team with detailed logs 
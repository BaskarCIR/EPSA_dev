# Firestore Data Migration Script

This script helps migrate your Firestore data from snake_case to camelCase field names.

## Prerequisites

1. Make sure you have the Firebase Admin SDK credentials file
2. Python 3.7 or higher installed
3. Required Python packages:
   - firebase-admin
   - asyncio

## Setup

1. Set the environment variable for your Firebase credentials:
   ```bash
   # On Windows
   set FIREBASE_CREDENTIALS_PATH=path/to/your/firebase-credentials.json

   # On Linux/Mac
   export FIREBASE_CREDENTIALS_PATH=path/to/your/firebase-credentials.json
   ```

2. Install required packages:
   ```bash
   pip install firebase-admin
   ```

## Running the Migration

1. Navigate to the scripts directory:
   ```bash
   cd EPSA-Backend/scripts
   ```

2. Run the migration script:
   ```bash
   python migrate_firestore_data.py
   ```

## What the Script Does

The script will:
1. Connect to your Firestore database
2. Iterate through all documents in the following collections:
   - users
   - organizations
   - subscriptions
3. Transform field names from snake_case to camelCase
4. Update each document with the new field names while preserving the data

## Field Mappings

### Users Collection
- `id` → `userId`
- `first_name` → `firstName`
- `last_name` → `lastName`
- `phone_number` → `phoneNumber`
- `organization_name` → `organizationName`
- `org_id` → `organizationId`
- `is_active` → `isActive`
- `created_at` → `createdAt`
- `updated_at` → `updatedAt`
- `hashed_password` → dropped (passwords live in Firebase Auth; never copied into the user doc)

### Organizations Collection
- `id` → `organizationId`
- `contact_email` → `contactEmail`
- `contact_phone` → `contactPhone`
- `is_active` → `isActive`
- `created_at` → `createdAt`
- `updated_at` → `updatedAt`
- `subscription_id` → `subscriptionId`

### Subscriptions Collection
- `id` → `subscriptionId`
- `billing_status` → `billingStatus`
- `is_auto_renew` → `isAutoRenew`
- `is_trial` → `isTrial`
- `member_limit` → `memberLimit`
- `organization_id` → `organizationId`
- `total_report_limit` → `totalReportLimit`
- `start_date` → `startDate`
- `end_date` → `endDate`
- `created_at` → `createdAt`
- `updated_at` → `updatedAt`

## Safety Measures

1. The script uses `merge=True` when updating documents, which means:
   - Only mapped fields will be updated
   - Existing fields not in the mapping will be preserved
   - No data will be deleted

2. Detailed logging:
   - Success/failure for each document migration
   - Error messages for failed migrations
   - Overall migration status

## Troubleshooting

If you encounter any issues:

1. Check the logs for specific error messages
2. Verify your Firebase credentials are correct
3. Ensure you have the necessary permissions in Firebase
4. Make sure your network connection is stable

## Backup Recommendation

Although the script is designed to be safe, it's recommended to:
1. Take a backup of your Firestore data before running the migration
2. Run the script in a test environment first
3. Verify the data after migration 
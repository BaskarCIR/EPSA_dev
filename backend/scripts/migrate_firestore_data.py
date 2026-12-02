from firebase_admin import firestore, initialize_app, credentials
import logging
import os
from typing import Dict, Any

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def init_firebase():
    """Initialize Firebase Admin SDK"""
    cred_path = os.getenv('FIREBASE_CREDENTIALS_PATH', 'C:/Users/rajnish/KrRajnish/EPSA_Dev/EPSA-Backend/credentials/firebase-admin.json')
    try:
        cred = credentials.Certificate(cred_path)
        initialize_app(cred)
        logger.info("Firebase Admin initialized successfully")
    except Exception as e:
        logger.error(f"Failed to initialize Firebase Admin: {str(e)}")
        raise

def snake_to_camel(snake_str: str) -> str:
    """Convert snake_case to camelCase"""
    components = snake_str.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

def transform_user_data(old_data: Dict[str, Any]) -> Dict[str, Any]:
    """Transform user data from old format to new format"""
    field_mappings = {
        'id': 'userId',
        'first_name': 'firstName',
        'last_name': 'lastName',
        'phone_number': 'phoneNumber',
        'organization_name': 'organizationName',
        'org_id': 'organizationId',
        'is_active': 'isActive',
        'created_at': 'createdAt',
        'updated_at': 'updatedAt',
    }

    # Passwords live in Firebase Auth; never copy a password hash into the
    # Firestore user document (it would be readable and is otherwise unused).
    drop_keys = {'hashed_password', 'hashedPassword'}

    new_data = {}
    for old_key, value in old_data.items():
        if old_key in drop_keys:
            continue
        new_key = field_mappings.get(old_key, old_key)
        new_data[new_key] = value

    return new_data

def transform_organization_data(old_data: Dict[str, Any]) -> Dict[str, Any]:
    """Transform organization data from old format to new format"""
    field_mappings = {
        'id': 'organizationId',
        'contact_email': 'contactEmail',
        'contact_phone': 'contactPhone',
        'is_active': 'isActive',
        'created_at': 'createdAt',
        'updated_at': 'updatedAt',
        'subscription_id': 'subscriptionId'
    }
    
    new_data = {}
    for old_key, value in old_data.items():
        new_key = field_mappings.get(old_key, old_key)
        new_data[new_key] = value
    
    return new_data

def transform_subscription_data(old_data: Dict[str, Any]) -> Dict[str, Any]:
    """Transform subscription data from old format to new format"""
    field_mappings = {
        'id': 'subscriptionId',
        'billing_status': 'billingStatus',
        'is_auto_renew': 'isAutoRenew',
        'is_trial': 'isTrial',
        'member_limit': 'memberLimit',
        'organization_id': 'organizationId',
        'total_report_limit': 'totalReportLimit',
        'start_date': 'startDate',
        'end_date': 'endDate',
        'created_at': 'createdAt',
        'updated_at': 'updatedAt'
    }
    
    new_data = {}
    for old_key, value in old_data.items():
        new_key = field_mappings.get(old_key, old_key)
        new_data[new_key] = value
    
    return new_data

async def migrate_collection(db: firestore.Client, collection_name: str, transform_func) -> None:
    """Migrate a collection's documents to the new format"""
    logger.info(f"Starting migration of {collection_name} collection...")
    
    # Get all documents in the collection
    docs = db.collection(collection_name).stream()
    
    for doc in docs:
        try:
            # Get the old data
            old_data = doc.to_dict()
            doc_id = doc.id
            
            # Transform the data
            new_data = transform_func(old_data)
            
            # Update the document with new data
            db.collection(collection_name).document(doc_id).set(new_data, merge=True)
            logger.info(f"Successfully migrated document {doc_id} in {collection_name}")
            
        except Exception as e:
            logger.error(f"Error migrating document {doc.id} in {collection_name}: {str(e)}")

async def main():
    """Main migration function"""
    try:
        # Initialize Firebase
        init_firebase()
        db = firestore.client()
        
        # Migrate each collection
        await migrate_collection(db, 'users', transform_user_data)
        await migrate_collection(db, 'organizations', transform_organization_data)
        await migrate_collection(db, 'subscriptions', transform_subscription_data)
        
        logger.info("Migration completed successfully!")
        
    except Exception as e:
        logger.error(f"Migration failed: {str(e)}")

if __name__ == "__main__":
    import asyncio
    asyncio.run(main()) 
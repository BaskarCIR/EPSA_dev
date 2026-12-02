import firebase_admin
from firebase_admin import credentials, firestore
from app.core.config import settings
from firebase_admin.firestore import FieldFilter

class FirebaseClient:
    _instance = None
    _initialized = False

    @classmethod
    def get_instance(cls):
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def __init__(self):
        if not FirebaseClient._initialized:
            try:
                # Try to get the default app
                firebase_admin.get_app()
            except ValueError:
                # If no default app exists, initialize it
                cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
                firebase_admin.initialize_app(cred)
            FirebaseClient._initialized = True
            self.db = firestore.client()

# Initialize Firebase client
firebase_client = FirebaseClient.get_instance()
db = firebase_client.db

class DatabaseService:
    @staticmethod
    def get_collection(collection_name: str):
        return db.collection(collection_name)

    @staticmethod
    async def create_document(collection_name: str, data: dict) -> str:
        doc_ref = db.collection(collection_name).document()
        doc_ref.set(data)
        return doc_ref.id

    @staticmethod
    async def get_document(collection_name: str, doc_id: str) -> dict:
        doc_ref = db.collection(collection_name).document(doc_id)
        doc = doc_ref.get()
        if doc.exists:
            return {**doc.to_dict(), "id": doc.id}
        return None

    @staticmethod
    async def query_documents(collection_name: str, conditions: list) -> list:
        """
        Query documents with multiple conditions
        Args:
            collection_name: Name of the collection
            conditions: List of tuples (field, operator, value)
                       e.g. [('field1', '==', 'value1'), ('field2', '>', 10)]
        Returns:
            List of documents matching the conditions
        """
        collection_ref = db.collection(collection_name)
        query = collection_ref
        
        # Build the filter conditions using the where method
        for field, operator, value in conditions:
            # Create a composite filter for each condition
            query = query.where(filter=FieldFilter(field, operator, value))
            
        docs = query.stream()
        result = []
        for doc in docs:
            doc_dict = doc.to_dict()
            doc_dict['id'] = doc.id  # Ensure id is always added
            result.append(doc_dict)
        return result

    @staticmethod
    async def update_document(collection_name: str, doc_id: str, data: dict) -> bool:
        doc_ref = db.collection(collection_name).document(doc_id)
        doc = doc_ref.get()
        if doc.exists:
            doc_ref.update(data)
            return True
        return False

    @staticmethod
    async def delete_document(collection_name: str, doc_id: str) -> bool:
        doc_ref = db.collection(collection_name).document(doc_id)
        doc = doc_ref.get()
        if doc.exists:
            doc_ref.delete()
            return True
        return False

    @staticmethod
    async def list_documents(collection_name: str) -> list:
        docs = db.collection(collection_name).stream()
        return [{**doc.to_dict(), "id": doc.id} for doc in docs] 
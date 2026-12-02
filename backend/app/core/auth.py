from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.core.config import settings
from app.models.user import User, UserRole
from firebase_admin import auth, credentials, initialize_app, firestore
import firebase_admin
import os
import logging

# Logging is configured once by the app; a module must not reconfigure the root logger.
logger = logging.getLogger(__name__)

# Initialize Firebase Admin
if not firebase_admin._apps:
    try:
        logger.info(f"Initializing Firebase Admin with credentials from: {settings.FIREBASE_CREDENTIALS_PATH}")
        cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
        initialize_app(cred)
        logger.info("Firebase Admin initialized successfully")
    except Exception as e:
        logger.error(f"Failed to initialize Firebase Admin: {str(e)}")
        raise

security = HTTPBearer()

# Role strings as stored on users/{uid}, matched exactly. Never lower-case or
# strip a role first: a case variant of "superadmin" must not count as one.
_ROLES = {
    "superadmin": UserRole.SUPERADMIN,
    "orgAdmin": UserRole.ORG_ADMIN,
    "org_admin": UserRole.ORG_ADMIN,  # legacy spelling (UserRole.ORG_ADMIN's value)
    "admin": UserRole.ORG_ADMIN,  # legacy: older Pro checkouts wrote "admin"
    "member": UserRole.MEMBER,
    "default": UserRole.DEFAULT,
}


def parse_role(raw: object, uid: str = "") -> UserRole:
    """The UserRole for a stored role value; anything unrecognised is DEFAULT."""
    role = _ROLES.get(raw) if isinstance(raw, str) else None
    if role is None:
        if raw not in (None, ""):
            logger.warning("Unrecognised role on user %s; treated as default", uid)
        return UserRole.DEFAULT
    return role


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        # Get the token from the Authorization header
        token = credentials.credentials
        
        # Verify the Firebase token with clock tolerance
        try:
            # Add clock tolerance of 60 seconds to handle timing issues
            decoded_token = auth.verify_id_token(token, clock_skew_seconds=60)
        except Exception as e:
            logger.error(f"Token verification failed: {str(e)}")
            raise credentials_exception
        
        # Get user data from the decoded token
        user_id = decoded_token.get('uid')
        email = decoded_token.get('email', '')
        name = decoded_token.get('name', '')
        
        if not user_id:
            logger.error("No user ID found in token")
            raise credentials_exception
        # uid only: token claims and emails are personal data and stay out of logs.
        logger.debug("Token verified for uid %s", user_id)
        
        # Fetch additional user data from Firestore (organizationId, role)
        organization_id = None
        user_role = None
        try:
            db = firestore.client()
            user_doc = db.collection('users').document(user_id).get()
            if user_doc.exists:
                user_data = user_doc.to_dict()
                organization_id = user_data.get('organizationId')
                user_role = parse_role(user_data.get('role'), user_id)
                logger.debug(f"Fetched from Firestore - organizationId: {organization_id}, role: {user_role}")
        except Exception as e:
            logger.warning(f"Could not fetch user data from Firestore: {e}")
            
        # Create a User object with the token data
        user = User(
            userId=user_id,
            email=email,
            firstName=name.split()[0] if name else "",
            lastName=" ".join(name.split()[1:]) if name and len(name.split()) > 1 else "",
            isActive=True,
            organizationId=organization_id,
            role=user_role,
            email_verified=bool(decoded_token.get('email_verified', False)),
        )
        
        return user
        
    except Exception as e:
        logger.error(f"Authentication error: {str(e)}")
        raise credentials_exception 
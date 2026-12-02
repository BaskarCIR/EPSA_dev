from firebase_admin import auth
from app.models.user import UserCreate, UserResponse
from firebase_admin import firestore
from app.services.email_service import EmailService
from app.core.config import settings
import asyncio
import logging

# Initialize Firestore client
db = firestore.client()
logger = logging.getLogger(__name__)


class UserRegistrationError(Exception):
    def __init__(self, code: str, user_message: str):
        super().__init__(user_message)
        self.code = code
        self.user_message = user_message


class UserService:
    @staticmethod
    async def create_user(user_data: UserCreate) -> UserResponse:
        try:
            if not user_data.termsAccepted:
                raise UserRegistrationError(
                    "TERMS_NOT_ACCEPTED",
                    "You must accept Terms and Conditions to register."
                )
            normalized_email = str(user_data.email).strip().lower()
            # Create user in Firebase Authentication
            firebase_user = auth.create_user(
                email=normalized_email,
                password=user_data.password,
                phone_number=user_data.phoneNumber,
                display_name=f"{user_data.firstName} {user_data.lastName}"
            )

            # Create user document in Firestore
            user_doc = {
                "userId": firebase_user.uid,
                "firstName": user_data.firstName,
                "lastName": user_data.lastName,
                "email": normalized_email,
                "phoneNumber": user_data.phoneNumber,
                "organizationName": user_data.organizationName,
                "role": "default",
                "status": "active",
                "emailVerified": False,
                "isActive": False,
                "termsAccepted": True,
                "termsAcceptedAt": firestore.SERVER_TIMESTAMP,
                "createdAt": firestore.SERVER_TIMESTAMP,
                "updatedAt": firestore.SERVER_TIMESTAMP
            }

            # Store user data in Firestore
            db.collection("users").document(firebase_user.uid).set(user_doc)

            # Send email notifications in background (non-blocking)
            async def send_emails_background():
                try:
                    user_full_name = f"{user_data.firstName} {user_data.lastName}"
                    admin_emails = getattr(settings, 'ADMIN_EMAIL', None)
                    await EmailService.send_registration_notification_async(
                        user_email=normalized_email,
                        user_name=user_full_name,
                        admin_emails=admin_emails if admin_emails else None,
                        from_email="support@epsa.app",
                        from_name="EPSA Support"
                    )
                except Exception as email_error:
                    # Log email error but don't fail user creation
                    print(f"Warning: Failed to send registration email: {str(email_error)}")

            # Create background task for email sending
            asyncio.create_task(send_emails_background())

            return UserResponse(
                userId=firebase_user.uid,
                firstName=user_data.firstName,
                lastName=user_data.lastName,
                email=normalized_email,
                phoneNumber=user_data.phoneNumber,
                organizationName=user_data.organizationName,
                role="default",
                status="active",
                termsAccepted=True
            )

        except Exception as e:
            # If there's an error, attempt to clean up the created user
            try:
                auth.delete_user(firebase_user.uid)
            except:
                pass
            logger.exception("Failed to create user")
            error_text = str(e).lower()

            if "email" in error_text and ("already" in error_text or "exists" in error_text or "in use" in error_text):
                raise UserRegistrationError(
                    "EMAIL_EXISTS",
                    "We could not complete registration with the provided details."
                )
            if "phone" in error_text and ("already" in error_text or "exists" in error_text or "in use" in error_text):
                raise UserRegistrationError(
                    "PHONE_EXISTS",
                    "We could not complete registration with the provided details."
                )
            if "invalid email" in error_text:
                raise UserRegistrationError("INVALID_EMAIL", "Please enter a valid email address.")
            if "password" in error_text:
                raise UserRegistrationError(
                    "INVALID_PASSWORD",
                    "Password is not valid. Please use a stronger password and try again."
                )

            raise UserRegistrationError(
                "REGISTRATION_FAILED",
                "We could not create your account right now. Please try again."
            )

    @staticmethod
    async def get_user_by_id(user_id: str) -> UserResponse:
        try:
            # Get user from Firestore
            user_doc = db.collection("users").document(user_id).get()
            if not user_doc.exists:
                raise Exception("User not found")

            user_data = user_doc.to_dict()
            return UserResponse(**user_data)

        except Exception as e:
            raise Exception(f"Failed to get user: {str(e)}")

    @staticmethod
    async def delete_user(user_id: str) -> bool:
        try:
            # Check if user exists in Firestore
            user_doc = db.collection("users").document(user_id).get()
            if not user_doc.exists:
                raise Exception("User not found")

            # Delete user from Firebase Authentication
            auth.delete_user(user_id)

            # Delete user document from Firestore
            db.collection("users").document(user_id).delete()

            return True

        except Exception as e:
            raise Exception(f"Failed to delete user: {str(e)}")

    @staticmethod
    async def get_all_users() -> list[UserResponse]:
        try:
            # Get all users from Firestore
            users_ref = db.collection("users")
            users = users_ref.stream()
            
            return [UserResponse(**user.to_dict()) for user in users]
        except Exception as e:
            raise Exception(f"Failed to get users: {str(e)}")

    @staticmethod
    async def update_user(user_id: str, user_data: dict) -> UserResponse:
        try:
            # Check if user exists in Firestore
            user_doc = db.collection("users").document(user_id).get()
            if not user_doc.exists:
                raise Exception("User not found")

            # Update user in Firebase Authentication if email is being changed
            if "email" in user_data:
                auth.update_user(user_id, email=user_data["email"])

            # Update user document in Firestore
            db.collection("users").document(user_id).update(user_data)

            # Get updated user data
            updated_doc = db.collection("users").document(user_id).get()
            return UserResponse(**updated_doc.to_dict())

        except Exception as e:
            raise Exception(f"Failed to update user: {str(e)}") 
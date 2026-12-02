import firebase_admin
from firebase_admin import credentials, auth
from twilio.rest import Client
from app.core.config import settings
import logging
import random
import string

logger = logging.getLogger(__name__)

PHONE_OTP_SENT_MESSAGE = "If this phone number is registered, a verification code has been sent."

# Initialize Firebase Admin
cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
firebase_admin.initialize_app(cred)

# Initialize Twilio Client
twilio_client = Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN)

class AuthService:
    @staticmethod
    def generate_verification_code():
        """Generate a 6-digit verification code"""
        return ''.join(random.choices(string.digits, k=6))

    @staticmethod
    async def send_verification_code(phone_number: str):
        """Send verification code via Twilio Verify.

        The answer is the same whether or not the number is registered, so the
        endpoint can't be used to find out which numbers have accounts. An SMS
        only goes out for a registered number.
        """
        try:
            user = auth.get_user_by_phone_number(phone_number)
        except auth.UserNotFoundError:
            user = None
        except Exception:
            logger.warning("Phone OTP: user lookup failed", exc_info=True)
            user = None

        if user:
            try:
                twilio_client.verify.v2.services(settings.TWILIO_VERIFY_SERVICE_ID) \
                    .verifications \
                    .create(to=phone_number, channel='sms')
            except Exception:
                logger.warning("Phone OTP: Twilio send failed", exc_info=True)

        return {"success": True, "message": PHONE_OTP_SENT_MESSAGE}

    @staticmethod
    async def verify_phone_number(phone_number: str, verification_code: str):
        """Verify phone number with Twilio Verify and Firebase"""
        invalid = {"success": False, "message": "Invalid verification code"}
        try:
            # An unregistered number gets the same answer as a wrong code.
            try:
                user = auth.get_user_by_phone_number(phone_number)
            except auth.UserNotFoundError:
                return invalid
            except Exception:
                logger.warning("Phone OTP: user lookup failed", exc_info=True)
                return invalid
            if not user:
                return invalid

            # Verify the code using Twilio Verify
            verification_check = twilio_client.verify.v2.services(settings.TWILIO_VERIFY_SERVICE_ID) \
                .verification_checks \
                .create(to=phone_number, code=verification_code)

            if verification_check.status == 'approved':
                # Create custom token for Firebase if verification is successful
                custom_token = auth.create_custom_token(user.uid)
                return {
                    "success": True,
                    "firebase_token": custom_token,
                    "userId": user.uid,
                    "message": "Phone number verified successfully"
                }
            else:
                return invalid
        except Exception:
            logger.warning("Phone OTP: verification check failed", exc_info=True)
            return invalid 
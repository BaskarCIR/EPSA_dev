from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel
from app.services.auth_service import AuthService
from app.services.user_service import UserService
from app.services.user_service import UserRegistrationError
from app.services.email_service import EmailService
from app.core.config import settings
from app.services.cache_service import cache_service
from app.models.user import UserCreate
from app.services.org_matching_service import OrgMatchingService, is_org_match_candidate
from app.services.org_admin_service import (
    notify_pending_org_join_request,
    apply_pending_org_join_if_eligible,
    pending_org_user_fields,
    user_has_pending_org_join,
)
from firebase_admin import auth, firestore
from firebase_admin.firestore import SERVER_TIMESTAMP
import asyncio
import hashlib
import logging
from datetime import datetime, timedelta, timezone
from uuid import uuid4

router = APIRouter()
logger = logging.getLogger(__name__)

class PhoneNumberRequest(BaseModel):
    phoneNumber: str

class VerificationRequest(BaseModel):
    phoneNumber: str
    verificationCode: str

class AuthResponse(BaseModel):
    success: bool
    message: str
    firebaseToken: str | None = None
    data: dict | None = None


class ErrorDetail(BaseModel):
    code: str
    message: str
    field: str | None = None
    requestId: str | None = None


class ApiErrorResponse(BaseModel):
    detail: ErrorDetail

class DeleteUserRequest(BaseModel):
    user_id: str

class GoogleLoginRequest(BaseModel):
    idToken: str
    termsAccepted: bool = False

class GoogleLoginResponse(BaseModel):
    success: bool
    message: str
    firebaseToken: str | None = None

class MicrosoftLoginRequest(BaseModel):
    idToken: str
    termsAccepted: bool = False

class MicrosoftLoginResponse(BaseModel):
    success: bool
    message: str
    firebaseToken: str | None = None

class DetailsRequest(BaseModel):
    idToken:          str
    firstName:        str
    lastName:         str
    phoneNumber:      str
    email:            str
    organizationName: str


class SyncEmailVerificationRequest(BaseModel):
    idToken: str


async def _send_email_verification(email: str) -> bool:
    """Email a Firebase verification link. Failures are logged, never raised.

    Once the user follows the link, /auth/sync-email-verification marks them
    verified and applies any org join request held until then.
    """
    try:
        # The Admin SDK call is blocking HTTP; keep it off the event loop.
        # (send_email_async already runs SMTP in an executor.)
        link = await asyncio.to_thread(
            auth.generate_email_verification_link,
            email,
            auth.ActionCodeSettings(url=f"{settings.APP_URL.rstrip('/')}/auth/reset-password"),
        )
        sent = await EmailService.send_email_verification_async(email, link)
    except Exception:
        logger.exception("Could not send email verification link")
        return False
    if not sent:
        logger.error("Email verification link was not sent")
    return bool(sent)


_VERIFICATION_RESEND_COOLDOWN = timedelta(hours=24)


def _verification_recently_sent(sent_at) -> bool:
    if not isinstance(sent_at, datetime):
        return False
    if sent_at.tzinfo is None:
        sent_at = sent_at.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - sent_at < _VERIFICATION_RESEND_COOLDOWN


async def _send_sso_verification_if_needed(user_ref, user_record, existing: dict) -> None:
    """Email a verification link to an SSO user whose email Firebase hasn't verified.

    Firebase doesn't treat every provider's email as verified (Microsoft never
    is), and the frontend only sends links for password accounts. Without this,
    an org join request held for verification would never go through. Users
    already in an org are skipped, and links are re-sent at most once a day.
    """
    if not user_record.email or user_record.email_verified:
        return
    if existing.get("organizationId"):
        return
    if _verification_recently_sent(existing.get("emailVerificationSentAt")):
        return
    if await _send_email_verification(user_record.email):
        user_ref.update({"emailVerificationSentAt": SERVER_TIMESTAMP})


def _error_detail(code: str, message: str, field: str | None = None) -> dict:
    return {
        "code": code,
        "message": message,
        "field": field,
        "requestId": str(uuid4())
    }


def _raise_api_error(status_code: int, code: str, message: str, field: str | None = None) -> None:
    raise HTTPException(status_code=status_code, detail=_error_detail(code, message, field))


REGISTER_RESPONSES = {
    400: {
        "model": ApiErrorResponse,
        "description": "Bad Request",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "TERMS_NOT_ACCEPTED",
                        "message": "You must accept Terms and Conditions to register.",
                        "field": "termsAccepted",
                        "requestId": "9e7d07f0-56d4-4d3c-a6d9-0538d646dc40"
                    }
                }
            }
        },
    },
    409: {
        "model": ApiErrorResponse,
        "description": "Conflict",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "EMAIL_ALREADY_REGISTERED",
                        "message": "This email is already registered. Please login or use Forgot Password.",
                        "field": "email",
                        "requestId": "f8db95b0-4dd7-46a9-8983-2ab582e03f58"
                    }
                }
            }
        },
    },
    500: {
        "model": ApiErrorResponse,
        "description": "Internal Server Error",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "REGISTRATION_FAILED",
                        "message": "We could not process registration. Please try again.",
                        "field": None,
                        "requestId": "f7e84c41-31ba-46f0-91fc-d8035b8d090e"
                    }
                }
            }
        },
    },
}

SYNC_EMAIL_VERIFICATION_RESPONSES = {
    400: {
        "model": ApiErrorResponse,
        "description": "Email not verified",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "EMAIL_NOT_VERIFIED",
                        "message": "Please verify your email address before login.",
                        "field": None,
                        "requestId": "1728fdfc-cf7c-4d2b-8403-a646f4eff0ed"
                    }
                }
            }
        },
    },
    401: {
        "model": ApiErrorResponse,
        "description": "Unauthorized",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "INVALID_ID_TOKEN",
                        "message": "Invalid authentication token.",
                        "field": None,
                        "requestId": "5ad20d3d-faf8-4eb9-b6f3-c2ca0f4dafc7"
                    }
                }
            }
        },
    },
}

PHONE_SEND_RESPONSES = {
    500: {
        "model": ApiErrorResponse,
        "description": "OTP Send Failed",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "PHONE_OTP_SEND_FAILED",
                        "message": "Failed to send OTP. Please try again.",
                        "field": None,
                        "requestId": "6722b694-5c33-41f2-a8ce-a1149b166e7c"
                    }
                }
            }
        },
    },
}

PHONE_VERIFY_RESPONSES = {
    400: {
        "model": ApiErrorResponse,
        "description": "OTP Verification Failed",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "PHONE_OTP_VERIFY_FAILED",
                        "message": "Invalid OTP. Please try again.",
                        "field": None,
                        "requestId": "af59856e-a09f-48f3-bd26-f6b72c8fd16f"
                    }
                }
            }
        },
    },
}

ID_TOKEN_ERROR_RESPONSES = {
    401: {
        "model": ApiErrorResponse,
        "description": "Unauthorized",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "INVALID_ID_TOKEN",
                        "message": "Invalid authentication token.",
                        "field": None,
                        "requestId": "4ab3839b-3d6b-42a3-a5f7-5db7b7727cc9"
                    }
                }
            }
        },
    },
}

DETAILS_RESPONSES = {
    400: {
        "model": ApiErrorResponse,
        "description": "Details update failed",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "DETAILS_UPDATE_FAILED",
                        "message": "Could not save account details. Please verify your inputs and try again.",
                        "field": None,
                        "requestId": "fdd7b65d-cdac-422f-ba31-26f47cc27417"
                    }
                }
            }
        },
    },
    401: ID_TOKEN_ERROR_RESPONSES[401],
    404: {
        "model": ApiErrorResponse,
        "description": "User not found",
        "content": {
            "application/json": {
                "example": {
                    "detail": {
                        "code": "USER_NOT_FOUND",
                        "message": "User not found. Please sign in first.",
                        "field": None,
                        "requestId": "f24aef4f-f1f8-4a42-876d-e35ac4904c97"
                    }
                }
            }
        },
    },
}


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    responses=REGISTER_RESPONSES
)
async def register_user(user_data: UserCreate):
    db = firestore.client()
    org_candidates = OrgMatchingService.list_active_organizations(db)
    member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
    org_email_violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email=user_data.email,
        user_org_name=user_data.organizationName,
        organizations=org_candidates,
        member_domain_org_map=member_domain_map,
    )
    if org_email_violation:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "ORG_EMAIL_REQUIRED",
            org_email_violation,
            "email",
        )

    try:
        user = await UserService.create_user(user_data)
        # The org join request is held until the email is verified:
        # /auth/sync-email-verification applies it then. An unverified address
        # proves nothing, and would let anyone pose as a colleague.

        return AuthResponse(
            success=True,
            message="Registration successful. Please verify your email to activate your account.",
            data={
                "user": user.dict(),
                "requiresEmailVerification": True,
                "verificationMethod": "firebase_link",
                "verificationDispatched": False
            }
        )
    except UserRegistrationError as e:
        if e.code == "EMAIL_EXISTS":
            _raise_api_error(
                status.HTTP_409_CONFLICT,
                "EMAIL_ALREADY_REGISTERED",
                "This email is already registered. Please login or use Forgot Password.",
                "email"
            )
        if e.code == "PHONE_EXISTS":
            _raise_api_error(
                status.HTTP_409_CONFLICT,
                "PHONE_ALREADY_REGISTERED",
                "This phone number is already registered. Please use a different number.",
                "phoneNumber"
            )

        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            e.code,
            e.user_message,
            "termsAccepted" if e.code == "TERMS_NOT_ACCEPTED" else None
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Registration failed")
        _raise_api_error(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "REGISTRATION_FAILED",
            "We could not process registration. Please try again."
        )


@router.post(
    "/sync-email-verification",
    response_model=AuthResponse,
    responses=SYNC_EMAIL_VERIFICATION_RESPONSES
)
async def sync_email_verification(request: SyncEmailVerificationRequest):
    try:
        decoded = auth.verify_id_token(request.idToken, clock_skew_seconds=60)
    except Exception:
        _raise_api_error(
            status.HTTP_401_UNAUTHORIZED,
            "INVALID_ID_TOKEN",
            "Invalid authentication token."
        )

    uid = decoded.get("uid")
    email_verified = bool(decoded.get("email_verified"))

    if not uid:
        _raise_api_error(
            status.HTTP_401_UNAUTHORIZED,
            "INVALID_ID_TOKEN",
            "Invalid authentication token."
        )

    if not email_verified:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "EMAIL_NOT_VERIFIED",
            "Please verify your email address before login."
        )

    user_ref = firestore.client().collection("users").document(uid)
    user_snapshot = user_ref.get()
    if user_snapshot.exists:
        user_data = user_snapshot.to_dict() or {}
        user_ref.update({
            "isActive": True,
            "emailVerified": True,
            "updatedAt": SERVER_TIMESTAMP
        })
        await apply_pending_org_join_if_eligible(
            db=firestore.client(),
            user_id=uid,
            user_email=str(user_data.get("email") or decoded.get("email") or ""),
            user_org_name=str(user_data.get("organizationName") or ""),
            user_name=f"{user_data.get('firstName', '')} {user_data.get('lastName', '')}".strip(),
        )

    return AuthResponse(
        success=True,
        message="Email verification status synced.",
        data={"emailVerified": True}
    )


def _client_ip(http_request: Request) -> str:
    # nginx overwrites X-Real-IP with the client address (taken from Cloudflare's
    # CF-Connecting-IP), so unlike the first X-Forwarded-For entry a client
    # cannot choose it. Without nginx (local dev) use the socket peer.
    real_ip = http_request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip
    return http_request.client.host if http_request.client else "unknown"


def _throttle_phone_otp_send(phone_number: str, http_request: Request) -> None:
    """429 once a phone number or client IP has used up its OTP sends for the window.

    Counted before the user lookup, so registered and unregistered numbers
    hit the limit alike. Fails open when no cache is reachable.
    """
    window = settings.PHONE_OTP_SEND_WINDOW_SECONDS
    phone = "".join(phone_number.split())
    phone_key = "phone_otp_send:phone:" + hashlib.sha256(phone.encode()).hexdigest()
    ip_key = "phone_otp_send:ip:" + _client_ip(http_request)
    for key, limit in (
        (phone_key, settings.PHONE_OTP_SEND_LIMIT_PER_PHONE),
        (ip_key, settings.PHONE_OTP_SEND_LIMIT_PER_IP),
    ):
        count = cache_service.incr(key, window)
        if count is not None and count > limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=_error_detail(
                    "PHONE_OTP_RATE_LIMITED",
                    "Too many verification codes requested. Please try again later.",
                ),
                headers={"Retry-After": str(window)},
            )


@router.post(
    "/phone-send-verification",
    response_model=AuthResponse,
    responses=PHONE_SEND_RESPONSES
)
async def send_verification(request: PhoneNumberRequest, http_request: Request):
    _throttle_phone_otp_send(request.phoneNumber, http_request)
    try:
        result = await AuthService.send_verification_code(request.phoneNumber)
        return AuthResponse(
            success=result["success"],
            message=result["message"]
        )
    except Exception:
        _raise_api_error(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "PHONE_OTP_SEND_FAILED",
            "Failed to send OTP. Please try again."
        )

@router.post(
    "/phone-verify",
    response_model=AuthResponse,
    responses=PHONE_VERIFY_RESPONSES
)
async def verify_phone(request: VerificationRequest):
    try:
        # Verify the code
        verification_result = await AuthService.verify_phone_number(
            request.phoneNumber,
            request.verificationCode
        )
        
        if not verification_result["success"]:
            return AuthResponse(
                success=False,
                message=verification_result["message"]
            )

        # The verify_phone_number method already returns a custom token
        return AuthResponse(
            success=True,
            message="Phone number verified successfully",
            firebaseToken=verification_result["firebase_token"],
            data={
                "user": {
                    "userId": verification_result["userId"],
                    "phoneNumber": request.phoneNumber,
                    "role": verification_result.get("role", "USER")
                }
            }
        )
    except Exception:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "PHONE_OTP_VERIFY_FAILED",
            "Invalid OTP. Please try again."
        )
    
@router.post("/google", response_model=GoogleLoginResponse, responses=ID_TOKEN_ERROR_RESPONSES)
async def google_login(request: GoogleLoginRequest):
    """
    1) Verify the Firebase ID token from the client
    2) Upsert a user document in Firestore for that UID
    3) Issue a Firebase custom token back to the client
    """
    # 1) validate the incoming Firebase ID token
    try:
        decoded = auth.verify_id_token(request.idToken, clock_skew_seconds=60)
    except Exception:
        _raise_api_error(
            status.HTTP_401_UNAUTHORIZED,
            "INVALID_ID_TOKEN",
            "Invalid authentication token."
        )

    uid = decoded["uid"]
    db  = firestore.client()
    user_ref = db.collection("users").document(uid)

    # 2) if user doesn't exist, create a new Firestore document
    # fetch the Firebase Auth profile
    user_record = auth.get_user(uid)

    # upsert full user doc
    now = SERVER_TIMESTAMP
    user_snapshot = user_ref.get()
    if not user_snapshot.exists:
        if not request.termsAccepted:
            _raise_api_error(
                status.HTTP_400_BAD_REQUEST,
                "TERMS_NOT_ACCEPTED",
                "You must accept Terms and Conditions to continue.",
                "termsAccepted"
            )
        user_ref.set({
            "userId":           uid,
            "createdAt":        now,
            "updatedAt":        now,
            "email":            user_record.email or "",
            "firstName":        (user_record.display_name or "").split(" ")[0],
            "lastName":         " ".join((user_record.display_name or "").split(" ")[1:]),
            "isActive":         True,
             "organizationId":   None,
            "organizationName": None,
            "phoneNumber":      user_record.phone_number or None,
            "role":             "default",
            "status":           "active",
            "termsAccepted":    True,
            "termsAcceptedAt":  now,
        })
    else:
        # keep your updatedAt fresh on every login
        user_ref.update({
            "updatedAt": now
        })

    existing = (user_snapshot.to_dict() or {}) if user_snapshot.exists else {}
    await _send_sso_verification_if_needed(user_ref, user_record, existing)

    # 3) mint a custom token for sign-in
    custom_token = auth.create_custom_token(uid).decode()
    return GoogleLoginResponse(
        success=True,
        message="Login or registration successful",
        firebaseToken=custom_token
    )

@router.post("/microsoft", response_model=MicrosoftLoginResponse, responses=ID_TOKEN_ERROR_RESPONSES)
async def microsoft_login(request: MicrosoftLoginRequest):
    """
    1) Verify the incoming Firebase ID token
    2) Upsert a user document in Firestore for that UID
    3) Issue a Firebase custom token back to the client
    """
    # 1) Validate the Firebase ID token
    try:
        decoded = auth.verify_id_token(request.idToken, clock_skew_seconds=60)
    except Exception:
        _raise_api_error(
            status.HTTP_401_UNAUTHORIZED,
            "INVALID_ID_TOKEN",
            "Invalid authentication token."
        )

    uid = decoded["uid"]
    db  = firestore.client()
    user_ref = db.collection("users").document(uid)

    # 2) Upsert user record
    user_record = auth.get_user(uid)
    now = SERVER_TIMESTAMP
    user_snapshot = user_ref.get()
    if not user_snapshot.exists:
        if not request.termsAccepted:
            _raise_api_error(
                status.HTTP_400_BAD_REQUEST,
                "TERMS_NOT_ACCEPTED",
                "You must accept Terms and Conditions to continue.",
                "termsAccepted"
            )
        user_ref.set({
            "userId":           uid,
            "createdAt":        now,
            "updatedAt":        now,
            "email":            user_record.email or "",
            "firstName":        (user_record.display_name or "").split(" ")[0],
            "lastName":         " ".join((user_record.display_name or "").split(" ")[1:]),
            "isActive":         True,
            "organizationId":   None,
            "organizationName": None,
            "phoneNumber":      user_record.phone_number or None,
            "role":             "default",
            "status":           "active",
            "termsAccepted":    True,
            "termsAcceptedAt":  now,
        })
    else:
        user_ref.update({"updatedAt": now})

    existing = (user_snapshot.to_dict() or {}) if user_snapshot.exists else {}
    await _send_sso_verification_if_needed(user_ref, user_record, existing)

    # 3) Mint and return a custom token
    custom_token = auth.create_custom_token(uid).decode()
    return MicrosoftLoginResponse(
        success=True,
        message="Login or registration successful",
        firebaseToken=custom_token
    )

@router.post("/details", response_model=AuthResponse, responses=DETAILS_RESPONSES)
async def update_details(request: DetailsRequest):
    """
    1) Verify the Firebase ID token
    2) Update the Firestore users doc with the given fields
    3) Return success
    """
    # 1) validate the incoming Firebase ID token
    try:
        decoded = auth.verify_id_token(request.idToken, clock_skew_seconds=60)
    except Exception:
        _raise_api_error(
            status.HTTP_401_UNAUTHORIZED,
            "INVALID_ID_TOKEN",
            "Invalid authentication token."
        )

    uid    = decoded["uid"]
    db     = firestore.client()
    user_ref = db.collection("users").document(uid)

    # The login email can't be changed here: switching it through the Admin SDK
    # would keep the account's email_verified flag and make an unproven
    # address look verified. Only an account with no email (some SSO
    # providers) may set one, and it is stored as unverified. The Firebase
    # record decides that, not the ID token, whose claims stay stale for up
    # to an hour after an email is set.
    try:
        account_email = str(auth.get_user(uid).email or "").strip().lower()
    except Exception:
        logger.exception("Could not load Firebase user for details update")
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "DETAILS_UPDATE_FAILED",
            "Could not save account details. Please verify your inputs and try again."
        )
    token_email = str(decoded.get("email") or "").strip().lower()
    if account_email and request.email.strip().lower() != account_email:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "EMAIL_CHANGE_NOT_ALLOWED",
            "Your account email can't be changed here. Please use the email you signed in with.",
            "email",
        )
    email_verified = (
        bool(account_email)
        and token_email == account_email
        and bool(decoded.get("email_verified"))
    )

    def _list_active_org_candidates() -> list[tuple[str, dict]]:
        snap = db.collection("organizations").stream()
        out: list[tuple[str, dict]] = []
        for doc in snap:
            data = doc.to_dict() or {}
            if is_org_match_candidate(data):
                out.append((doc.id, data))
        return out

    try:
        if account_email:
            auth.update_user(uid, phone_number=request.phoneNumber)
        else:
            auth.update_user(
                uid,
                email=request.email,
                email_verified=False,
                phone_number=request.phoneNumber
            )
    except Exception as e:
        # Could be “phone number already in use” or similar
        logger.exception("Auth update failed")
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "DETAILS_UPDATE_FAILED",
            "Could not save account details. Please verify your inputs and try again."
        )

    # 2) make sure the user exists
    if not user_ref.get().exists:
        _raise_api_error(
            status.HTTP_404_NOT_FOUND,
            "USER_NOT_FOUND",
            "User not found. Please sign in first."
        )

    # 2.5) If organization appears to exist, enforce join rules before saving details.
    org_candidates = _list_active_org_candidates()
    member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
    org_email_violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email=request.email,
        user_org_name=request.organizationName,
        organizations=org_candidates,
        member_domain_org_map=member_domain_map,
    )
    if org_email_violation:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "ORG_EMAIL_REQUIRED",
            org_email_violation,
            "email",
        )

    match = OrgMatchingService.match_existing_org(
        user_email=request.email,
        user_org_name=request.organizationName,
        organizations=org_candidates,
        member_domain_org_map=member_domain_map,
    )
    # Generic email trying to join an existing org => block and instruct.
    if match and match.is_generic_email_domain:
        _raise_api_error(
            status.HTTP_400_BAD_REQUEST,
            "GENERIC_EMAIL_ORG_EXISTS",
            f"Organization '{match.organization_name}' already exists. Please sign in with your organization email (not {request.email.split('@')[-1]}).",
            "email",
        )

    # An unverified email can't prove the user belongs to the org, so the join
    # request waits for /auth/sync-email-verification (which applies it).
    if match and email_verified:
        matched_org_doc = db.collection("organizations").document(match.organization_id).get()
        matched_org_data = matched_org_doc.to_dict() if matched_org_doc.exists else {}

        # Put user into pending approval state (do not assign orgId here)
        user_ref.update({
            "firstName": request.firstName,
            "lastName": request.lastName,
            "phoneNumber": request.phoneNumber,
            "email": request.email,
            "organizationName": request.organizationName,
            **pending_org_user_fields(match.organization_id, match.organization_name),
            "updatedAt": SERVER_TIMESTAMP,
        })

        await notify_pending_org_join_request(
            db=db,
            org_id=match.organization_id,
            org_data=matched_org_data,
            user_email=request.email,
            user_name=f"{request.firstName} {request.lastName}".strip() or request.email,
        )

        _raise_api_error(
            status.HTTP_409_CONFLICT,
            "ORG_APPROVAL_REQUIRED",
            "Organization match found; pending org admin approval.",
            "organizationName",
        )

    # 3) apply the updates
    user_ref.update({
        "firstName":        request.firstName,
        "lastName":         request.lastName,
        "phoneNumber":      request.phoneNumber,
        "email":            request.email,
        "organizationName": request.organizationName,
        "updatedAt":        SERVER_TIMESTAMP
    })

    # Only once every check has passed: the account just got its first email.
    if not account_email:
        await _send_email_verification(request.email)

    # 4) return the standard AuthResponse
    return AuthResponse(
        success=True,
        message="Details saved successfully"
    )

# @router.delete("/users/{user_id}")
# async def delete_user(user_id: str):
#     try:
#         await UserService.delete_user(user_id)
#         return {"message": "User deleted successfully"}
#     except Exception as e:
#         raise HTTPException(status_code=400, detail=str(e))

# @router.get("/users", response_model=list[UserResponse])
# async def get_all_users():
#     try:
#         users = await UserService.get_all_users()
#         return users
#     except Exception as e:
#         raise HTTPException(status_code=400, detail=str(e))

# @router.put("/users/{user_id}", response_model=UserResponse)
# async def update_user(user_id: str, user_data: UserUpdate):
#     try:
#         # Convert Pydantic model to dict and remove None values
#         update_data = {k: v for k, v in user_data.dict().items() if v is not None}
#         updated_user = await UserService.update_user(user_id, update_data)
#         return updated_user
#     except Exception as e:
#         raise HTTPException(status_code=400, detail=str(e)) 
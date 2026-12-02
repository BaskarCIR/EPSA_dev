from pydantic import BaseModel, EmailStr
from typing import Optional
from enum import Enum

class UserRole(str, Enum):
    SUPERADMIN = "superadmin"
    ORG_ADMIN = "org_admin"
    MEMBER = "member"
    DEFAULT = "default"

class UserStatus(str, Enum):
    ACTIVE = "active"
    INACTIVE = "inactive"
    PENDING = "pending"

class OrganizationInfo(BaseModel):
    organizationId: str
    name: str
    address: Optional[str] = None
    contactEmail: Optional[str] = None
    contactPhone: Optional[str] = None
    status: str = "active"
    subscriptionId: Optional[str] = None

class UserBase(BaseModel):
    email: EmailStr
    firstName: str
    lastName: str

class UserCreate(BaseModel):
    firstName: str
    lastName: str
    email: EmailStr
    password: str
    phoneNumber: str
    organizationName: str
    termsAccepted: bool

class UserInDB(BaseModel):
    userId: str
    firstName: str
    lastName: str
    email: EmailStr
    phoneNumber: str
    organizationName: str
    role: UserRole
    status: UserStatus
    isActive: bool = True
    createdAt: str
    updatedAt: str
    organizationId: Optional[str] = None
    requestedOrganizationId: Optional[str] = None
    requestedOrganizationName: Optional[str] = None
    orgJoinApprovalStatus: Optional[str] = None  # pending | approved | rejected

class User(UserBase):
    userId: str
    isActive: bool
    organizationId: Optional[str] = None
    role: Optional[UserRole] = None
    # From the verified ID token's `email_verified` claim. Defaults to False so a
    # User built without it never counts as verified.
    email_verified: bool = False

    class Config:
        from_attributes = True

class UserResponse(BaseModel):
    userId: str
    firstName: str
    lastName: str
    email: str
    phoneNumber: str
    organizationName: str
    organization: Optional[OrganizationInfo] = None
    role: UserRole
    status: UserStatus
    termsAccepted: Optional[bool] = None
    subscription: Optional[dict] = None
    organizationId: Optional[str] = None
    requestedOrganizationId: Optional[str] = None
    requestedOrganizationName: Optional[str] = None
    orgJoinApprovalStatus: Optional[str] = None  # pending | approved | rejected

class UserUpdate(BaseModel):
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    email: Optional[EmailStr] = None
    phoneNumber: Optional[str] = None
    organizationName: Optional[str] = None
    organizationId: Optional[str] = None
    role: Optional[UserRole] = None
    status: Optional[UserStatus] = None
    requestedOrganizationId: Optional[str] = None
    requestedOrganizationName: Optional[str] = None
    orgJoinApprovalStatus: Optional[str] = None  # pending | approved | rejected
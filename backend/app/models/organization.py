from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field

class Organization(BaseModel):
    organizationId: Optional[str] = Field(default=None)
    name: str
    address: Optional[str] = None
    contactEmail: Optional[str] = None
    contactPhone: Optional[str] = None
    createdAt: datetime = Field(default_factory=datetime.utcnow)
    isActive: bool = True
    orgAdmins: List[str] = Field(default_factory=list)  # List of user IDs who are org admins
    subscriptionId: Optional[str] = None
    subscription: Optional[Dict[str, Any]] = None
    updatedAt: Optional[datetime] = None

class OrganizationCreate(BaseModel):
    name: str
    address: Optional[str] = None
    contactEmail: Optional[str] = None
    contactPhone: Optional[str] = None
    isActive: bool = True
    orgAdmins: List[str] = Field(default_factory=list)
    subscriptionId: Optional[str] = None

class OrganizationUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    contactEmail: Optional[str] = None
    contactPhone: Optional[str] = None
    isActive: Optional[bool] = None
    orgAdmins: Optional[List[str]] = None
    subscriptionId: Optional[str] = None
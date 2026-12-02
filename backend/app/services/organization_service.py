from datetime import datetime
from typing import List, Optional
from app.models.organization import Organization, OrganizationCreate, OrganizationUpdate
from app.services.fb_db_service import DatabaseService
from firebase_admin import firestore

class OrganizationService:
    COLLECTION_NAME = "organizations"

    async def create_organization(self, organization: OrganizationCreate) -> Organization:
        org_data = organization.dict()
        # Convert to camelCase
        org_data = {
            "organizationId": "",  # Will be updated after creation
            "name": org_data.get("name", ""),
            "address": org_data.get("address", ""),
            "contactEmail": org_data.get("contact_email", ""),
            "contactPhone": org_data.get("contact_phone", ""),
            "status": org_data.get("status", "active"),
            "createdAt": firestore.SERVER_TIMESTAMP,
            "updatedAt": firestore.SERVER_TIMESTAMP
        }
        
        org_id = await DatabaseService.create_document(self.COLLECTION_NAME, org_data)
        # Update the org_data with the id
        org_data["organizationId"] = org_id
        # Update the document to include the id
        await DatabaseService.update_document(self.COLLECTION_NAME, org_id, {"organizationId": org_id})
        return Organization(**org_data)

    async def get_organization(self, organization_id: str) -> Optional[Organization]:
        org_data = await DatabaseService.get_document(self.COLLECTION_NAME, organization_id)
        if org_data:
            return Organization(**org_data)
        return None

    async def list_organizations(self) -> List[Organization]:
        orgs_data = await DatabaseService.list_documents(self.COLLECTION_NAME)
        db = firestore.client()
        
        # Process each organization and add subscription details if available
        organizations = []
        for org_data in orgs_data:
            # If organization has subscription_id, fetch subscription details
            if org_data.get('subscriptionId'):
                sub_doc = db.collection('subscriptions').document(org_data['subscriptionId']).get()
                if sub_doc.exists:
                    subscription_data = sub_doc.to_dict()
                    # Add subscription details to org_data
                    org_data['subscription'] = subscription_data
            
            organizations.append(Organization(**org_data))
        
        return organizations

    async def update_organization(self, organization_id: str, organization: OrganizationUpdate) -> Optional[Organization]:
        update_data = organization.dict(exclude_unset=True)
        update_data["updatedAt"] = firestore.SERVER_TIMESTAMP
        
        success = await DatabaseService.update_document(self.COLLECTION_NAME, organization_id, update_data)
        if success:
            return await self.get_organization(organization_id)
        return None

    async def delete_organization(self, organization_id: str) -> bool:
        return await DatabaseService.delete_document(self.COLLECTION_NAME, organization_id)

    async def add_org_admin(self, organization_id: str, user_id: str) -> Optional[Organization]:
        org = await self.get_organization(organization_id)
        if org:
            if user_id not in org.orgAdmins:
                org.orgAdmins.append(user_id)
                org.updatedAt = firestore.SERVER_TIMESTAMP
                await DatabaseService.update_document(
                    self.COLLECTION_NAME,
                    organization_id,
                    {"orgAdmins": org.orgAdmins, "updatedAt": org.updatedAt}
                )
            return org
        return None

    async def remove_org_admin(self, organization_id: str, user_id: str) -> Optional[Organization]:
        org = await self.get_organization(organization_id)
        if org:
            if user_id in org.orgAdmins:
                org.orgAdmins.remove(user_id)
                org.updatedAt = firestore.SERVER_TIMESTAMP
                await DatabaseService.update_document(
                    self.COLLECTION_NAME,
                    organization_id,
                    {"orgAdmins": org.orgAdmins, "updatedAt": org.updatedAt}
                )
            return org
        return None

    async def is_org_admin(self, organization_id: str, user_id: str) -> bool:
        org = await self.get_organization(organization_id)
        return org is not None and user_id in org.orgAdmins 
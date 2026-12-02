import { getFirestore, collection, getDocs, getDoc, doc, addDoc, updateDoc } from 'firebase/firestore';
import { auth } from '@/lib/firebase';
import { listUsers, getUserById } from './userDirectory';

export interface User {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl?: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  phoneNumber?: string;
  organizationName?: string;
  organizationId?: string;
  requestedOrganizationId?: string | null;
  requestedOrganizationName?: string | null;
  orgJoinApprovalStatus?: 'pending' | 'approved' | 'rejected' | null;
  status: string;
}

export interface UserUpdate {
  firstName?: string;
  lastName?: string;
  email?: string;
  phoneNumber?: string;
  organizationName?: string;
  organizationId?: string;
  role?: string;
  status?: string;
}

export interface Organization {
  organizationId: string;
  name: string;
  isActive: boolean;
  orgAdmins: string[];
  createdAt: string;
  updatedAt?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  subscriptionId?: string;
  subscription?: {
    subscriptionId: string;
    billingStatus: string;
    isAutoRenew: boolean;
    isTrial: boolean;
    memberLimit: number;
    period: string;
    price: number;
    totalReportLimit: number;
    startDate: string;
    endDate: string;
    createdAt: string;
    updatedAt: string;
  };
}

export interface OrganizationCreate {
  name: string;
  isActive?: boolean;
  orgAdmins?: string[];
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
}

export interface OrganizationUpdate {
  name?: string;
  is_active?: boolean;
  org_admin?: string[];
}

// interface FirebaseUser {
//   id: string;
//   displayName?: string;
//   email?: string;
//   photoURL?: string;
//   role?: string;
//   is_active?: boolean;
//   created_at?: string;
//   updated_at?: string;
// }

// Other users' documents are not readable from the client (Firestore rules);
// the backend returns the users the caller's role may see.
export const getAllUsers = async (): Promise<User[]> => {
  try {
    const users = await listUsers();

    return users.map(data => {
      return {
        userId: data.docId,
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        email: data.email || '',
        avatarUrl: data.avatarUrl || '',
        role: data.role || 'DEFAULT',
        isActive: data.isActive ?? true,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
        phoneNumber: data.phoneNumber || '',
        organizationName: data.organizationName || '',
        organizationId: data.organizationId || '',
        requestedOrganizationId: data.requestedOrganizationId ?? null,
        requestedOrganizationName: data.requestedOrganizationName ?? null,
        orgJoinApprovalStatus: data.orgJoinApprovalStatus ?? null,
        status: data.status || (data.isActive ? 'ACTIVE' : 'INACTIVE')
      };
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    throw error;
  }
};

export const updateUser = async (userId: string, userData: UserUpdate): Promise<User> => {
  try {
    const db = getFirestore();
    const userRef = doc(db, 'users', userId);
    
    const updateData = {
      ...userData,
      updated_at: new Date().toISOString()
    };
    
    await updateDoc(userRef, updateData);

    // Fetch the updated user data. Only your own doc is readable directly;
    // anyone else's comes back through the role-scoped backend directory.
    let data: Record<string, any> | undefined;
    if (userId === auth.currentUser?.uid) {
      data = (await getDoc(userRef)).data();
    } else {
      data = await getUserById(userId);
    }

    return {
      userId,
      firstName: data?.firstName || '',
      lastName: data?.lastName || '',
      email: data?.email || '',
      avatarUrl: data?.avatarUrl || '',
      role: data?.role || 'DEFAULT',
      isActive: data?.isActive ?? true,
      createdAt: data?.createdAt || new Date().toISOString(),
      updatedAt: data?.updatedAt || new Date().toISOString(),
      phoneNumber: data?.phoneNumber || '',
      organizationName: data?.organizationName || '',
      organizationId: data?.organizationId || '',
      status: data?.status || (data?.isActive ? 'ACTIVE' : 'INACTIVE')
    };
  } catch (error) {
    console.error("Error updating user:", error);
    throw error;
  }
};

// Organization API functions
export const createOrganization = async (data: OrganizationCreate): Promise<Organization> => {
  try {
    const db = getFirestore();
    const orgsRef = collection(db, 'organizations');
    
    const newOrgData = {
      ...data,
      isActive: data.isActive ?? true,
      orgAdmins: data.orgAdmins || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    
    const docRef = await addDoc(orgsRef, newOrgData);
    
    return {
      organizationId: docRef.id,
      ...newOrgData,
    };
  } catch (error) {
    console.error('Error creating organization:', error);
    throw new Error('Failed to create organization');
  }
};

export async function getOrganization(orgId: string): Promise<Organization> {
  try {
    const db = getFirestore();
    const orgDoc = await getDoc(doc(db, 'organizations', orgId));
    if (!orgDoc.exists()) {
      throw new Error('Organization not found');
    }
    
    const data = orgDoc.data();
    return {
      organizationId: orgDoc.id,
      name: data.name || '',
      isActive: data.isActive || false,
      orgAdmins: data.orgAdmins || [],
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString(),
      contactEmail: data.contactEmail,
      contactPhone: data.contactPhone,
      address: data.address,
      subscriptionId: data.subscriptionId,
      subscription: data.subscription
    };
  } catch (error) {
    console.error('Error fetching organization:', error);
    throw error;
  }
}

export const getAllOrganizations = async (): Promise<Organization[]> => {
  try {
    const db = getFirestore();
    const orgsRef = collection(db, 'organizations');
    const snapshot = await getDocs(orgsRef);
    
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        organizationId: doc.id,
        name: data.name || '',
        isActive: data.isActive ?? true,
        orgAdmins: data.orgAdmins || [],
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        address: data.address,
        subscriptionId: data.subscriptionId,
        subscription: data.subscription
      };
    });
  } catch (error) {
    console.error('Error fetching organizations:', error);
    throw new Error('Failed to fetch organizations');
  }
};

export const updateOrganization = async (id: string, data: OrganizationUpdate): Promise<Organization> => {
  try {
    const db = getFirestore();
    const orgRef = doc(db, 'organizations', id);
    
    const updateData = {
      ...data,
      updated_at: new Date().toISOString(),
    };
    
    await updateDoc(orgRef, updateData);
    
    // Fetch the updated organization
    const updatedDoc = await getDoc(orgRef);
    const updatedData = updatedDoc.data();
    
    return {
      organizationId: updatedDoc.id,
      name: updatedData?.name || '',
      isActive: updatedData?.isActive ?? true,
      orgAdmins: updatedData?.orgAdmins || [],
      createdAt: updatedData?.createdAt || new Date().toISOString(),
      updatedAt: updatedData?.updatedAt || new Date().toISOString(),
      contactEmail: updatedData?.contactEmail,
      contactPhone: updatedData?.contactPhone,
      address: updatedData?.address,
      subscriptionId: updatedData?.subscriptionId,
      subscription: updatedData?.subscription
    };
  } catch (error) {
    console.error('Error updating organization:', error);
    throw new Error('Failed to update organization');
  }
};

export const addOrgAdmin = async (orgId: string, userId: string): Promise<Organization> => {
  try {
    const db = getFirestore();
    const orgRef = doc(db, 'organizations', orgId);
    const orgDoc = await getDoc(orgRef);
    
    if (!orgDoc.exists()) {
      throw new Error('Organization not found');
    }
    
    const data = orgDoc.data();
    const currentAdmins = data?.orgAdmins || [];
    
    if (!currentAdmins.includes(userId)) {
      await updateDoc(orgRef, {
        orgAdmins: [...currentAdmins, userId],
        updatedAt: new Date().toISOString()
      });
    }
    
    // Fetch the updated organization
    const updatedDoc = await getDoc(orgRef);
    const updatedData = updatedDoc.data();
    
    return {
      organizationId: updatedDoc.id,
      name: updatedData?.name || '',
      isActive: updatedData?.isActive ?? true,
      orgAdmins: updatedData?.orgAdmins || [],
      createdAt: updatedData?.createdAt || new Date().toISOString(),
      updatedAt: updatedData?.updatedAt || new Date().toISOString(),
      contactEmail: updatedData?.contactEmail,
      contactPhone: updatedData?.contactPhone,
      address: updatedData?.address,
      subscriptionId: updatedData?.subscriptionId,
      subscription: updatedData?.subscription
    };
  } catch (error) {
    console.error('Error adding organization admin:', error);
    throw new Error('Failed to add organization admin');
  }
};

export const removeOrgAdmin = async (orgId: string, userId: string): Promise<Organization> => {
  try {
    const db = getFirestore();
    const orgRef = doc(db, 'organizations', orgId);
    const orgDoc = await getDoc(orgRef);
    
    if (!orgDoc.exists()) {
      throw new Error('Organization not found');
    }
    
    const data = orgDoc.data();
    const currentAdmins = data?.orgAdmins || [];
    
    await updateDoc(orgRef, {
      orgAdmins: currentAdmins.filter((adminId: string) => adminId !== userId),
      updatedAt: new Date().toISOString()
    });
    
    // Fetch the updated organization
    const updatedDoc = await getDoc(orgRef);
    const updatedData = updatedDoc.data();
    
    return {
      organizationId: updatedDoc.id,
      name: updatedData?.name || '',
      isActive: updatedData?.isActive ?? true,
      orgAdmins: updatedData?.orgAdmins || [],
      createdAt: updatedData?.createdAt || new Date().toISOString(),
      updatedAt: updatedData?.updatedAt || new Date().toISOString(),
      contactEmail: updatedData?.contactEmail,
      contactPhone: updatedData?.contactPhone,
      address: updatedData?.address,
      subscriptionId: updatedData?.subscriptionId,
      subscription: updatedData?.subscription
    };
  } catch (error) {
    console.error('Error removing organization admin:', error);
    throw new Error('Failed to remove organization admin');
  }
};

// Function to get organization admin details
export const getOrgAdminDetails = async (orgId: string): Promise<User[]> => {
  try {
    const db = getFirestore();
    const orgRef = doc(db, 'organizations', orgId);
    const orgDoc = await getDoc(orgRef);
    
    if (!orgDoc.exists()) {
      return [];
    }
    
    const orgData = orgDoc.data();
    const adminIds = orgData?.orgAdmins || [];
    
    if (adminIds.length === 0) {
      return [];
    }
    
    // Fetch admin users (via the backend directory)
    const admins = await listUsers({ ids: adminIds });

    return admins.map(data => {
      return {
        userId: data.docId,
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        email: data.email || '',
        avatarUrl: data.avatarUrl || '',
        role: data.role || 'DEFAULT',
        isActive: data.isActive ?? true,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
        phoneNumber: data.phoneNumber || '',
        organizationName: data.organizationName || '',
        organizationId: data.organizationId || '',
        status: data.status || (data.isActive ? 'ACTIVE' : 'INACTIVE')
      };
    });
  } catch (error) {
    console.error('Error fetching org admin details:', error);
    return [];
  }
};

// Function to get organization members
export const getOrgMembers = async (orgId: string): Promise<User[]> => {
  try {
    const members = await listUsers({ organizationId: orgId });

    return members.map(data => {
      return {
        userId: data.docId,
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        email: data.email || '',
        avatarUrl: data.avatarUrl || '',
        role: data.role || 'DEFAULT',
        isActive: data.isActive ?? true,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
        phoneNumber: data.phoneNumber || '',
        organizationName: data.organizationName || '',
        organizationId: data.organizationId || '',
        status: data.status || (data.isActive ? 'ACTIVE' : 'INACTIVE')
      };
    });
  } catch (error) {
    console.error('Error fetching org members:', error);
    return [];
  }
}; 
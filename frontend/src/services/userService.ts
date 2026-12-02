
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth } from '@/lib/firebase';


export interface OrganizationInfo {
  organizationId: string;
  name: string;
  address?: string;
  contactEmail?: string;
  contactPhone?: string;
  status: string;
  subscriptionId?: string;
}

export interface SubscriptionInfo {
  end_date: string;
  member_limit: number;
  created_at: string;
  period: string;
  is_auto_renew: boolean;
  endDate: string;
  total_report_limit: number;
  price: number;
  organizationId: string;
  totalReportLimit: number;
  subscription_id: string;
  isAutoRenew: boolean;
  org_id: string;
  billing_status: string;
  memberLimit: number;
  isTrial: boolean;
  createdAt: string;
  billingStatus: string;
  is_trial: boolean;
  start_date: string;
  startDate: string;
  planType?: string;
}

export interface UserInfo {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  organizationName: string;
  organizationId: string;
  requestedOrganizationId?: string;
  requestedOrganizationName?: string;
  orgJoinApprovalStatus?: 'pending' | 'approved' | 'rejected' | null;
  emailVerified?: boolean;
  isActive?: boolean;
  organization?: OrganizationInfo;
  subscription?: SubscriptionInfo;
  role: 'superadmin' | 'org_admin' | 'member' | 'default';
  status: 'active' | 'inactive' | 'pending';
}

export const userService = {
  async getUserInfo(): Promise<UserInfo> {
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        window.location.href = "/auth/login";
        throw new Error('No authenticated user found');
      }

      const db = getFirestore();
      
      // Get user data
      const userRef = doc(db, 'users', currentUser.uid);
      const userDoc = await getDoc(userRef);
      if (!userDoc.exists()) {
        // Bootstrap a minimal user profile for newly authenticated users
        const bootstrapData = {
          firstName: '',
          lastName: '',
          email: currentUser.email || '',
          phoneNumber: '',
          organizationName: '',
          organizationId: '',
          emailVerified: currentUser.emailVerified || false,
          isActive: true,
          role: 'default',
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(userRef, bootstrapData, { merge: true });
        // Continue using bootstrap data for the response
        const userInfo: UserInfo = {
          userId: currentUser.uid,
          firstName: bootstrapData.firstName,
          lastName: bootstrapData.lastName,
          email: bootstrapData.email,
          phoneNumber: bootstrapData.phoneNumber,
          organizationName: bootstrapData.organizationName,
          organizationId: bootstrapData.organizationId,
          emailVerified: bootstrapData.emailVerified,
          isActive: bootstrapData.isActive,
          role: bootstrapData.role as UserInfo['role'],
          status: bootstrapData.status as UserInfo['status'],
        };
        return userInfo;
      }
      
      const userData = userDoc.data();
      
      // Initialize user info
      let userInfo: UserInfo = {
        userId: currentUser.uid,
        firstName: userData.firstName || '',
        lastName: userData.lastName || '',
        email: userData.email || '',
        phoneNumber: userData.phoneNumber || '',
        organizationName: userData.organizationName || '',
        organizationId: userData.organizationId || '',
        requestedOrganizationId: userData.requestedOrganizationId,
        requestedOrganizationName: userData.requestedOrganizationName,
        orgJoinApprovalStatus: userData.orgJoinApprovalStatus ?? null,
        emailVerified: userData.emailVerified ?? currentUser.emailVerified ?? false,
        isActive: userData.isActive ?? true,
        role: userData.role || 'default',
        status: userData.status || 'active'
      };
      
      // If user has an organization, get organization data
      if (userData.organizationId) {
        const orgDoc = await getDoc(doc(db, 'organizations', userData.organizationId));
        if (orgDoc.exists()) {
          const orgData = orgDoc.data();
          userInfo.organization = {
            organizationId: orgDoc.id,
            name: orgData.name || '',
            address: orgData.address || '',
            contactEmail: orgData.contactEmail || '',
            contactPhone: orgData.contactPhone || '',
            status: orgData.status || 'active',
            subscriptionId: orgData.subscriptionId
          };
          
          // If organization has a subscription, get subscription data
          if (orgData.subscriptionId) {
            const subDoc = await getDoc(doc(db, 'subscriptions', orgData.subscriptionId));
            if (subDoc.exists()) {
              const subData = subDoc.data();
              // Prefer currentPeriodStart/currentPeriodEnd (no duplicate); fallback to legacy startDate/endDate
              const periodStart = subData.currentPeriodStart ?? subData.startDate;
              const periodEnd = subData.currentPeriodEnd ?? subData.endDate;
              const startIso = periodStart?.toDate?.()?.toISOString?.() ?? (typeof periodStart === 'string' ? periodStart : '');
              const endIso = periodEnd?.toDate?.()?.toISOString?.() ?? (typeof periodEnd === 'string' ? periodEnd : '');
              userInfo.subscription = {
                end_date: endIso,
                member_limit: subData.memberLimit || 0,
                created_at: subData.createdAt?.toDate?.()?.toISOString() || '',
                period: subData.period || '',
                is_auto_renew: subData.isAutoRenew || false,
                endDate: endIso,
                total_report_limit: subData.totalReportLimit || 0,
                price: subData.price || 0,
                organizationId: userData.organizationId,
                totalReportLimit: subData.totalReportLimit || 0,
                subscription_id: subDoc.id,
                isAutoRenew: subData.isAutoRenew || false,
                org_id: userData.organizationId,
                billing_status: subData.billingStatus || 'active',
                memberLimit: subData.memberLimit || 0,
                isTrial: subData.isTrial || false,
                createdAt: subData.createdAt?.toDate?.()?.toISOString() || '',
                billingStatus: subData.billingStatus || 'active',
                is_trial: subData.isTrial || false,
                start_date: startIso,
                startDate: startIso,
                planType: subData.planType || 'basic'
              };
            }
          }
        }
      }
      
      return userInfo;
    } catch (error: any) {
      console.error('Error details:', {
        message: error.message,
        stack: error.stack
      });
      throw error;
    }
  }
};
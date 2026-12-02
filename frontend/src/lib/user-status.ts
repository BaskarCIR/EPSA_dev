export enum UserStatus {
  ACTIVE = "active",
  INACTIVE = "inactive",
  PENDING = "pending",
}

export const statusLabels: Record<UserStatus, string> = {
  [UserStatus.ACTIVE]: "Active",
  [UserStatus.INACTIVE]: "Inactive",
  [UserStatus.PENDING]: "Pending",
};

export function isValidStatus(status: string): status is UserStatus {
  return Object.values(UserStatus).includes(status as UserStatus);
} 
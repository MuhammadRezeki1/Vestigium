export interface DriverMe {
  user: {
    id: string;
    name: string;
    email: string;
    phoneE164?: string | null;
  };
  activeMembership: {
    id: string;
    organizationId: string;
    organizationName: string;
    timezone: string;
    roleCode: string;
    roleName: string;
    status: string;
  };
  memberships: Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    timezone: string;
    roleCode: string;
    roleName: string;
    status: string;
  }>;
}

export interface DriverNavCounts {
  assigned: number | null;
  accepted: number | null;
  inProgress: number | null;
  completed: number | null;
}

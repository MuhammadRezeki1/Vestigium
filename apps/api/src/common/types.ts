import { Request } from 'express';
import { RoleCode } from '@fleetops/contracts';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  phoneE164?: string | null;
  isActive: boolean;
}

export interface AuthenticatedMembership {
  id: string;
  organizationId: string;
  userId: string;
  roleId: string;
  roleCode: RoleCode;
  status: string;
  organizationName: string;
  timezone: string;
}

export interface FleetOpsRequest extends Request {
  user?: AuthenticatedUser;
  membership?: AuthenticatedMembership;
  organizationId?: string;
  idempotencyKey?: string;
}


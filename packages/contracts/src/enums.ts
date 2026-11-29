export enum RoleCode {
  ADMIN = 'admin',
  OPERATOR = 'operator',
  DRIVER = 'driver',
  VIEWER = 'viewer',
}

export enum MembershipStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
}

export enum VehicleStatus {
  AVAILABLE = 'available',
  IN_SERVICE = 'in_service',
  OUT_OF_SERVICE = 'out_of_service',
}

export enum JobStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELED = 'canceled',
}

export enum StopType {
  PICKUP = 'pickup',
  DROPOFF = 'dropoff',
  SERVICE = 'service',
}

export enum StopStatus {
  PENDING = 'pending',
  ARRIVED = 'arrived',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum StopEventType {
  ARRIVED = 'arrived',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum DispatchAssignmentStatus {
  ASSIGNED = 'assigned',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELED = 'canceled',
}

export enum TripEndReason {
  COMPLETED = 'completed',
  ABORTED = 'aborted',
}

export enum IncidentType {
  OVERDUE_JOB = 'overdue_job',
  STALE_GPS = 'stale_gps',
  VEHICLE_ISSUE = 'vehicle_issue',
  MANUAL = 'manual',
}

export enum IncidentSeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

export enum IncidentStatus {
  OPEN = 'open',
  ACKNOWLEDGED = 'acknowledged',
  RESOLVED = 'resolved',
}

export enum IncidentEventType {
  OPENED = 'opened',
  ASSIGNED = 'assigned',
  ACKNOWLEDGED = 'acknowledged',
  RESOLVED = 'resolved',
  REOPENED = 'reopened',
}

export enum InspectionOverallStatus {
  PASS = 'pass',
  ISSUE = 'issue',
}

export enum InspectionItemResult {
  OK = 'ok',
  ISSUE = 'issue',
  NOT_CHECKED = 'not_checked',
}

export enum MaintenanceWorkOrderStatus {
  OPEN = 'open',
  IN_PROGRESS = 'in_progress',
  DONE = 'done',
  CANCELED = 'canceled',
}

export enum ReportPeriodPolicy {
  PREVIOUS_CALENDAR_DAY = 'previous_calendar_day',
}

export enum ReportRunStatus {
  QUEUED = 'queued',
  GENERATING = 'generating',
  GENERATED = 'generated',
  COMPLETED = 'completed',
  PARTIAL_FAILED = 'partial_failed',
  FAILED = 'failed',
}

export enum ReportDeliveryStatus {
  PENDING = 'pending',
  SUBMITTED = 'submitted',
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  FAILED = 'failed',
  UNCERTAIN = 'uncertain',
}

export enum ReportDeliveryAttemptStatus {
  STARTED = 'started',
  SUBMITTED = 'submitted',
  FAILED = 'failed',
  UNCERTAIN = 'uncertain',
}

export enum FreshnessStatus {
  FRESH = 'fresh',
  STALE = 'stale',
  NEVER_SEEN = 'never_seen',
}


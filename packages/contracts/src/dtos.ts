import { z } from 'zod';
import {
  RoleCode,
  MembershipStatus,
  VehicleStatus,
  JobStatus,
  StopType,
  StopStatus,
  StopEventType,
  DispatchAssignmentStatus,
  TripEndReason,
  IncidentType,
  IncidentSeverity,
  IncidentStatus,
  InspectionOverallStatus,
  InspectionItemResult,
  MaintenanceWorkOrderStatus,
  ReportRunStatus,
  ReportDeliveryStatus,
  FreshnessStatus,
} from './enums.js';

// Auth DTOs
export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const SwitchOrganizationSchema = z.object({
  organizationId: z.string().uuid(),
});
export type SwitchOrganizationDto = z.infer<typeof SwitchOrganizationSchema>;

// Membership DTOs
export const RegisterMemberSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
  phone: z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/, 'Nomor harus format E.164')]).optional(),
  roleCode: z.enum(['admin', 'operator', 'driver', 'viewer']),
}).strict();
export type RegisterMemberDto = z.infer<typeof RegisterMemberSchema>;

export const UpdateMemberPhoneSchema = z.object({
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Nomor harus format E.164, misalnya +6281234567890'),
}).strict();
export type UpdateMemberPhoneDto = z.infer<typeof UpdateMemberPhoneSchema>;

export const CreateMembershipSchema = z.object({
  userId: z.string().uuid(),
  roleId: z.string().uuid(),
});
export type CreateMembershipDto = z.infer<typeof CreateMembershipSchema>;

// Vehicle DTOs
const optionalText = (max: number) => z.string().trim().max(max).optional();
const optionalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Tanggal tidak valid').optional();

export const CreateVehicleSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(50).regex(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/, 'Kode hanya huruf, angka, dan tanda hubung'),
  plateNumber: z.string().trim().toUpperCase().transform((value) => value.replace(/\s+/g, ' '))
    .pipe(z.string().max(30).regex(/^[A-Z]{1,2} [0-9]{1,4}(?: [A-Z]{1,3})?$/, 'Format plat tidak valid'))
    .optional().nullable(),
  vehicleType: z.enum(['truck','van','pickup','motorcycle','other']).optional(),
  brand: optionalText(80),
  model: optionalText(80),
  productionYear: z.number().int().min(1900).max(new Date().getFullYear() + 1).optional(),
  chassisNumber: optionalText(80),
  engineNumber: optionalText(80),
  capacityValue: z.number().positive().max(1000000).optional(),
  capacityUnit: z.enum(['kg','ton']).optional(),
  poolLocation: optionalText(160),
  poolLatitude: z.number().finite().min(-90).max(90).optional(),
  poolLongitude: z.number().finite().min(-180).max(180).optional(),
  initialOdometer: z.number().min(0).max(10000000).optional(),
  odometerUnit: z.literal('km').optional(),
  operationalNotes: optionalText(1000),
  registrationExpiresOn: optionalDate,
  inspectionExpiresOn: optionalDate,
  insuranceExpiresOn: optionalDate,
}).strict().refine((v) => (v.capacityValue === undefined) === (v.capacityUnit === undefined), { path: ['capacityUnit'], message: 'Kapasitas dan satuan harus diisi bersama' })
  .refine((v) => (v.initialOdometer === undefined) === (v.odometerUnit === undefined), { path: ['odometerUnit'], message: 'Odometer dan satuan harus diisi bersama' })
  .refine((v) => (v.poolLatitude === undefined) === (v.poolLongitude === undefined), { path: ['poolLongitude'], message: 'Lintang dan bujur pool harus diisi bersama' })
  .refine((v) => v.poolLatitude === undefined || Boolean(v.poolLocation?.trim()), { path: ['poolLocation'], message: 'Nama atau alamat pool wajib diisi untuk titik peta' });
export type CreateVehicleDto = z.infer<typeof CreateVehicleSchema>;

// Customer DTOs
const CustomerFieldsSchema = z.object({
  name: z.string().trim().min(1).max(100),
  contactName: z.string().trim().max(100).optional().nullable(),
  contactPhone: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().min(1).max(500).optional().nullable(),
  latitude: z.number().finite().min(-90).max(90).optional().nullable(),
  longitude: z.number().finite().min(-180).max(180).optional().nullable(),
});
export const CreateCustomerSchema = CustomerFieldsSchema.refine(data => (data.latitude == null) === (data.longitude == null), {
  message: 'latitude and longitude must be provided together', path: ['longitude'],
}).refine(data => data.latitude == null || Boolean(data.address?.trim()), {
  message: 'address is required when customer location is provided', path: ['address'],
});
export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;
export const UpdateCustomerSchema = CustomerFieldsSchema.partial()
  .refine(data => Object.keys(data).length > 0, { message: 'At least one customer field is required' })
  .refine(data => (data.latitude === undefined) === (data.longitude === undefined), {
    message: 'latitude and longitude must be updated together', path: ['longitude'],
  })
  .refine(data => data.latitude == null || Boolean(data.address?.trim()), {
    message: 'address is required when updating customer location', path: ['address'],
  });
export type UpdateCustomerDto = z.infer<typeof UpdateCustomerSchema>;
export const GeocodeAddressSchema = z.string().trim().min(8).max(500);

// Job and Stops DTOs
export const JobStopInputSchema = z.object({
  sequenceNo: z.number().int().min(1),
  stopType: z.nativeEnum(StopType),
  address: z.string().trim().min(1),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  windowStartAt: z.string().datetime().optional().nullable(),
  windowEndAt: z.string().datetime().optional().nullable(),
  itemsDescription: z.string().trim().max(500).optional().nullable(),
}).refine(data => {
  if (data.windowStartAt && data.windowEndAt) {
    return new Date(data.windowEndAt) > new Date(data.windowStartAt);
  }
  return true;
}, {
  message: 'windowEndAt must be after windowStartAt',
  path: ['windowEndAt'],
});
export type JobStopInputDto = z.infer<typeof JobStopInputSchema>;
export const UpdateJobStopSchema = z.object({
  stopType: z.nativeEnum(StopType).optional(),
  address: z.string().trim().min(1).max(500).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  itemsDescription: z.string().trim().max(500).nullable().optional(),
}).refine(data => Object.keys(data).length > 0, { message: 'At least one stop field is required' })
  .refine(data => (data.latitude === undefined) === (data.longitude === undefined), {
    message: 'latitude and longitude must be updated together', path: ['longitude'],
  });
export type UpdateJobStopDto = z.infer<typeof UpdateJobStopSchema>;

const validRouteStops = (stops: JobStopInputDto[]) =>
  stops.length > 0 && stops[0].stopType === StopType.PICKUP &&
  stops.some(stop => stop.stopType === StopType.DROPOFF) &&
  stops.every((stop, index) => stop.sequenceNo === index + 1);

export const CreateJobSchema = z.object({
  referenceNo: z.string().trim().min(1).max(50),
  title: z.string().trim().min(1).max(150),
  customerId: z.string().uuid().optional().nullable(),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  stops: z.array(JobStopInputSchema).min(2),
}).refine(data => validRouteStops(data.stops), {
  message: 'Route must begin with pickup, contain a dropoff, and use consecutive stop numbers', path: ['stops'],
});
export type CreateJobDto = z.infer<typeof CreateJobSchema>;

export const UpdateJobSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  customerId: z.string().uuid().optional().nullable(),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  stops: z.array(JobStopInputSchema).optional(),
}).refine(data => !data.stops || validRouteStops(data.stops), {
  message: 'Route must begin with pickup, contain a dropoff, and use consecutive stop numbers', path: ['stops'],
});
export type UpdateJobDto = z.infer<typeof UpdateJobSchema>;

// Dispatch & Assignment
export const CreateAssignmentSchema = z.object({
  driverMembershipId: z.string().uuid(),
  vehicleId: z.string().uuid(),
});
export type CreateAssignmentDto = z.infer<typeof CreateAssignmentSchema>;

export const RejectAssignmentSchema = z.object({
  reason: z.string().trim().min(1).max(255),
});
export type RejectAssignmentDto = z.infer<typeof RejectAssignmentSchema>;

export const CancelAssignmentSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type CancelAssignmentDto = z.infer<typeof CancelAssignmentSchema>;

export const EndTripSchema = z.object({
  endReason: z.nativeEnum(TripEndReason),
  incidentDescription: z.string().optional(),
});
export type EndTripDto = z.infer<typeof EndTripSchema>;

// GPS Ingestion
export const GpsSampleSchema = z.object({
  sampleId: z.string().uuid(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(1000),
  capturedAt: z.string().datetime(),
  speedMps: z.number().min(0).optional().nullable(),
});
export type GpsSampleDto = z.infer<typeof GpsSampleSchema>;

export const GpsBatchSchema = z.object({
  samples: z.array(GpsSampleSchema).min(1).max(100),
});
export type GpsBatchDto = z.infer<typeof GpsBatchSchema>;

export interface GpsSampleResultDto {
  sampleId: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
}

// Stop Events & Proofs
export const CreateStopEventSchema = z.object({
  clientEventId: z.string().uuid(),
  eventType: z.nativeEnum(StopEventType),
  occurredAt: z.string().datetime(),
  note: z.string().trim().max(500).optional().nullable(),
  recipientName: z.string().trim().max(100).optional().nullable(),
  failureReason: z.string().trim().max(255).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  uploadId: z.string().uuid().optional().nullable(),
}).refine(data => {
  if (data.eventType === StopEventType.FAILED) {
    return !!data.failureReason && data.failureReason.trim().length > 0;
  }
  return true;
}, {
  message: 'failureReason is required when eventType is failed',
  path: ['failureReason'],
});
export type CreateStopEventDto = z.infer<typeof CreateStopEventSchema>;

export const CreateProofIntentSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024), // max 10MB
  checksumSha256: z.string().length(64),
});
export type CreateProofIntentDto = z.infer<typeof CreateProofIntentSchema>;

// Incidents
export const INCIDENT_TYPE_DETAIL_MIN_LENGTH = 3;
export const INCIDENT_TYPE_DETAIL_MAX_LENGTH = 120;
export const INCIDENT_DESCRIPTION_MIN_LENGTH = 10;
export const INCIDENT_DESCRIPTION_MAX_LENGTH = 500;
export const INCIDENT_ATTACHMENT_MAX_COUNT = 5;
export const INCIDENT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const INCIDENT_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

export const CreateIncidentSchema = z
  .object({
    type: z.nativeEnum(IncidentType),
    // Label tipe kendala yang diketik manual oleh pengguna. Hanya dipakai bersama `type=manual`;
    // string kosong dinormalisasi menjadi null agar form boleh mengirim nilai kosong.
    typeDetail: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
      z
        .string()
        .trim()
        .min(
          INCIDENT_TYPE_DETAIL_MIN_LENGTH,
          `typeDetail must be at least ${INCIDENT_TYPE_DETAIL_MIN_LENGTH} characters`
        )
        .max(
          INCIDENT_TYPE_DETAIL_MAX_LENGTH,
          `typeDetail must be at most ${INCIDENT_TYPE_DETAIL_MAX_LENGTH} characters`
        )
        .optional()
        .nullable()
    ),
    severity: z.nativeEnum(IncidentSeverity),
    description: z
      .string()
      .trim()
      .min(
        INCIDENT_DESCRIPTION_MIN_LENGTH,
        `description must be at least ${INCIDENT_DESCRIPTION_MIN_LENGTH} characters`
      )
      .max(
        INCIDENT_DESCRIPTION_MAX_LENGTH,
        `description must be at most ${INCIDENT_DESCRIPTION_MAX_LENGTH} characters`
      ),
    jobId: z.string().uuid().optional().nullable(),
    vehicleId: z.string().uuid().optional().nullable(),
    attachmentUploadIds: z.array(z.string().uuid()).max(INCIDENT_ATTACHMENT_MAX_COUNT).default([]),
  })
  .superRefine((data, ctx) => {
    if (new Set(data.attachmentUploadIds).size !== data.attachmentUploadIds.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['attachmentUploadIds'], message: 'Attachment IDs must be unique' });
    }
    const subjectCount = (data.jobId ? 1 : 0) + (data.vehicleId ? 1 : 0);
    if (subjectCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jobId'],
        message: 'Exactly one of jobId or vehicleId must be provided',
      });
    }

    const hasTypeDetail = typeof data.typeDetail === 'string' && data.typeDetail.length > 0;
    if (data.type === IncidentType.MANUAL && !hasTypeDetail) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['typeDetail'],
        message: 'typeDetail is required when incident type is manual',
      });
    }
    if (data.type !== IncidentType.MANUAL && hasTypeDetail) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['typeDetail'],
        message: 'typeDetail is only allowed when incident type is manual',
      });
    }
  });
export type CreateIncidentDto = z.infer<typeof CreateIncidentSchema>;

export const IncidentReportContextQuerySchema = z.object({
  jobId: z.string().uuid().optional(),
  vehicleId: z.string().uuid().optional(),
}).strict().refine((data) => Number(Boolean(data.jobId)) + Number(Boolean(data.vehicleId)) === 1, {
  path: ['jobId'],
  message: 'Exactly one of jobId or vehicleId must be provided',
});
export type IncidentReportContextQueryDto = z.infer<typeof IncidentReportContextQuerySchema>;

export const IncidentMediaTypeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
]);

export const CreateIncidentUploadIntentSchema = z.object({
  jobId: z.string().uuid().optional().nullable(),
  vehicleId: z.string().uuid().optional().nullable(),
  mimeType: IncidentMediaTypeSchema,
  sizeBytes: z.number().int().positive().max(INCIDENT_VIDEO_MAX_BYTES),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/i),
}).superRefine((data, ctx) => {
  if (Number(Boolean(data.jobId)) + Number(Boolean(data.vehicleId)) !== 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['jobId'], message: 'Exactly one of jobId or vehicleId must be provided' });
  }
  if (data.mimeType.startsWith('image/') && data.sizeBytes > INCIDENT_IMAGE_MAX_BYTES) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sizeBytes'], message: 'Image files must be 10 MB or smaller' });
  }
});
export type CreateIncidentUploadIntentDto = z.infer<typeof CreateIncidentUploadIntentSchema>;

export const AcknowledgeIncidentSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type AcknowledgeIncidentDto = z.infer<typeof AcknowledgeIncidentSchema>;

export const ResolveIncidentSchema = z.object({
  note: z.string().trim().min(1).max(500),
});
export type ResolveIncidentDto = z.infer<typeof ResolveIncidentSchema>;

export const ReopenIncidentSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
export type ReopenIncidentDto = z.infer<typeof ReopenIncidentSchema>;

// Geofences
export const CreateGeofenceSchema = z.object({
  name: z.string().trim().min(1).max(100),
  coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))).min(1),
});
export type CreateGeofenceDto = z.infer<typeof CreateGeofenceSchema>;

// Maintenance & Inspections
export const InspectionItemInputSchema = z.object({
  itemCode: z.string().trim().min(1).max(50),
  result: z.nativeEnum(InspectionItemResult),
  note: z.string().trim().max(255).optional().nullable(),
});
export type InspectionItemInputDto = z.infer<typeof InspectionItemInputSchema>;

export const CreateInspectionSchema = z.object({
  vehicleId: z.string().uuid(),
  overallStatus: z.nativeEnum(InspectionOverallStatus),
  items: z.array(InspectionItemInputSchema).min(1),
});
export type CreateInspectionDto = z.infer<typeof CreateInspectionSchema>;

export const CreateMaintenancePlanSchema = z.object({
  vehicleId: z.string().uuid(),
  serviceType: z.string().trim().min(1).max(100),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  dueOdometerKm: z.number().min(0).optional().nullable(),
}).refine(data => {
  return !!data.dueDate || (data.dueOdometerKm !== undefined && data.dueOdometerKm !== null);
}, {
  message: 'At least one of dueDate or dueOdometerKm must be provided',
  path: ['dueDate'],
});
export type CreateMaintenancePlanDto = z.infer<typeof CreateMaintenancePlanSchema>;

export const CreateMaintenanceWorkOrderSchema = z.object({
  vehicleId: z.string().uuid(),
  planId: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  odometerKm: z.number().min(0).optional().nullable(),
  cost: z.number().min(0).optional().nullable(),
});
export type CreateMaintenanceWorkOrderDto = z.infer<typeof CreateMaintenanceWorkOrderSchema>;

// Reports & Schedules
export const CreateReportScheduleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  localTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/), // HH:mm
  timezone: z.string().min(1),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  recipientMembershipIds: z.array(z.string().uuid()).min(1),
  enabled: z.boolean().default(true),
});
export type CreateReportScheduleDto = z.infer<typeof CreateReportScheduleSchema>;

export const UpdateReportScheduleSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  localTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
  timezone: z.string().min(1).optional(),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).optional(),
  recipientMembershipIds: z.array(z.string().uuid()).min(1).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateReportScheduleDto = z.infer<typeof UpdateReportScheduleSchema>;

export const RunReportTestSchema = z.object({
  recipientMembershipId: z.string().uuid(),
  period: z.enum(['today', 'previous_day']).default('today'),
}).strict();
export type RunReportTestDto = z.infer<typeof RunReportTestSchema>;

export const RecordConsentSchema = z.object({
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/),
  consentSource: z.string().trim().min(1).default('admin_recorded'),
  consentedAt: z.string().datetime().optional(),
});
export type RecordConsentDto = z.infer<typeof RecordConsentSchema>;

// WebSocket Event Types
export interface VehiclePositionUpdatedEvent {
  vehicleId: string;
  tripId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  capturedAt: string;
  receivedAt: string;
  freshnessStatus: FreshnessStatus;
}

export interface JobStatusChangedEvent {
  jobId: string;
  organizationId: string;
  status: JobStatus;
  updatedAt: string;
}

export interface IncidentChangedEvent {
  incidentId: string;
  organizationId: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  updatedAt: string;
}


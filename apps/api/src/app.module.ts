import { Module, Global } from '@nestjs/common';
import { DatabaseService } from './common/database.service.js';
import { RedisService } from './common/redis.service.js';
import { StorageService } from './common/storage.service.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { MembershipsController } from './modules/memberships/memberships.controller.js';
import { VehiclesController } from './modules/vehicles/vehicles.controller.js';
import { VehiclesService } from './modules/vehicles/vehicles.service.js';
import { CustomersController } from './modules/customers/customers.controller.js';
import { JobsController } from './modules/jobs/jobs.controller.js';
import { JobsService } from './modules/jobs/jobs.service.js';
import { DispatchController } from './modules/dispatch/dispatch.controller.js';
import { DispatchService } from './modules/dispatch/dispatch.service.js';
import { TripsController } from './modules/trips/trips.controller.js';
import { TripsService } from './modules/trips/trips.service.js';
import { GpsController } from './modules/gps/gps.controller.js';
import { GpsService } from './modules/gps/gps.service.js';
import { StopsController } from './modules/stops/stops.controller.js';
import { StopsService } from './modules/stops/stops.service.js';
import { MapController } from './modules/map/map.controller.js';
import { MapService } from './modules/map/map.service.js';
import { IncidentsController } from './modules/incidents/incidents.controller.js';
import { IncidentsService } from './modules/incidents/incidents.service.js';
import { GeofencesController } from './modules/geofences/geofences.controller.js';
import { MaintenanceController } from './modules/maintenance/maintenance.controller.js';
import { ReportsController } from './modules/reports/reports.controller.js';
import { ReportsService } from './modules/reports/reports.service.js';
import { DashboardController } from './modules/dashboard/dashboard.controller.js';
import { DashboardService } from './modules/dashboard/dashboard.service.js';
import { WhatsAppWebhookController } from './modules/whatsapp-webhook/whatsapp-webhook.controller.js';
import { AiController } from './modules/ai/ai.controller.js';
import { AiService } from './modules/ai/ai.service.js';
import { WahaWebhookController } from './modules/whatsapp-webhook/waha-webhook.controller.js';
import { WahaConnectionController } from './modules/whatsapp-connection/waha-connection.controller.js';
import { WahaConnectionService } from './modules/whatsapp-connection/waha-connection.service.js';
import { FleetGateway } from './modules/ws/fleet.gateway.js';
import { AppController } from './app.controller.js';

@Global()
@Module({
  providers: [DatabaseService, RedisService, StorageService, FleetGateway],
  exports: [DatabaseService, RedisService, StorageService, FleetGateway],
})
class CommonModule {}

@Module({
  imports: [CommonModule, AuthModule],
  controllers: [
    AppController,
    MembershipsController,
    VehiclesController,
    CustomersController,
    JobsController,
    DispatchController,
    TripsController,
    GpsController,
    StopsController,
    MapController,
    IncidentsController,
    GeofencesController,
    MaintenanceController,
    ReportsController,
    DashboardController,
    WhatsAppWebhookController,
    AiController,
    WahaWebhookController,
    WahaConnectionController,
  ],
  providers: [
    VehiclesService,
    JobsService,
    DispatchService,
    TripsService,
    GpsService,
    StopsService,
    MapService,
    IncidentsService,
    ReportsService,
    DashboardService,
    AiService,
    WahaConnectionService,
  ],
})
export class AppModule {}


import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../../common/redis.service.js';
import { DatabaseService } from '../../common/database.service.js';
import { RoleCode } from '@fleetops/contracts';
import { getAllowedOrigins } from '@fleetops/config';

@WebSocketGateway({
  cors: {
    origin: getAllowedOrigins(),
    credentials: true,
    methods: ['GET', 'POST'],
  },
  namespace: '/ws',
  path: '/ws',
})
export class FleetGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly redis: RedisService,
    private readonly db: DatabaseService
  ) {}

  async handleConnection(client: Socket) {
    try {
      // A single-use ticket allows a browser on a separate web domain to
      // authenticate without exposing its HttpOnly session cookie to JS.
      const cookieHeader = client.handshake.headers.cookie;
      const ticket = client.handshake.auth?.ticket;
      let sessionId: string | null | undefined;
      if (typeof ticket === 'string' && /^[A-Za-z0-9_-]{43}$/.test(ticket)) {
        sessionId = await this.redis.client.getdel(`ws-ticket:${ticket}`);
      }

      if (!sessionId && cookieHeader) {
        const match = cookieHeader.match(/fleetops_session=([^;]+)/);
        if (match) {
          sessionId = match[1];
        }
      }

      if (!sessionId) {
        client.disconnect();
        return;
      }

      const session = await this.redis.getSession(sessionId);
      if (!session) {
        client.disconnect();
        return;
      }

      // Load membership
      const memberRes = await this.db.query(
        `SELECT m.id, m.organization_id, r.code AS role_code
         FROM memberships m
         JOIN roles r ON m.role_id = r.id
         WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
        [session.userId, session.activeOrganizationId]
      );

      if (memberRes.rowCount === 0) {
        client.disconnect();
        return;
      }

      const membership = memberRes.rows[0];
      client.data = {
        userId: session.userId,
        organizationId: membership.organization_id,
        membershipId: membership.id,
        roleCode: membership.role_code,
      };

      // Automatically join driver's own room
      client.join(`driver:${membership.id}`);

      // If operator/admin/viewer, join fleet room
      if (membership.role_code !== RoleCode.DRIVER) {
        client.join(`org:${membership.organization_id}:fleet`);
      }
    } catch (err) {
      console.error('WS Connection error:', err);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    // Clean disconnection
  }

  broadcastVehiclePosition(organizationId: string, payload: any) {
    this.server.to(`org:${organizationId}:fleet`).emit('vehicle.position.updated', payload);
  }

  broadcastJobStatus(organizationId: string, payload: any) {
    this.server.to(`org:${organizationId}:fleet`).emit('job.status.changed', payload);
  }

  broadcastIncident(organizationId: string, payload: any) {
    this.server.to(`org:${organizationId}:fleet`).emit('incident.changed', payload);
  }

  broadcastGeofence(organizationId: string, payload: any) {
    this.server.to(`org:${organizationId}:fleet`).emit('geofence.event', payload);
  }
}


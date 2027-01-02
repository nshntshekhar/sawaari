import type { GeoPoint, IsoDateTime, Uuid } from './common';
import type {
  ActorType,
  AdminRole,
  NotificationChannel,
  NotificationStatus,
  SosStatus,
  TicketPriority,
  TicketStatus,
} from './enums';

/** public.sos_alerts */
export interface SosAlert {
  id: Uuid;
  tripId: Uuid | null;
  raisedByType: ActorType;
  raisedById: Uuid;
  location: GeoPoint | null;
  status: SosStatus;
  note: string | null;
  /** Which operator picked it up. Never null once status has left 'raised'. */
  acknowledgedByAdminId: Uuid | null;
  acknowledgedAt: IsoDateTime | null;
  resolvedAt: IsoDateTime | null;
  resolutionNote: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface RaiseSosInput {
  tripId?: Uuid | null;
  raisedByType: ActorType;
  raisedById: Uuid;
  location?: GeoPoint | null;
  note?: string | null;
}

/** public.notifications */
export interface AppNotification {
  id: Uuid;
  recipientType: ActorType;
  recipientId: Uuid;
  channel: NotificationChannel;
  title: string;
  body: string;
  data: Record<string, unknown>;
  tripId: Uuid | null;
  status: NotificationStatus;
  isRead: boolean;
  readAt: IsoDateTime | null;
  sentAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

/** public.support_tickets */
export interface SupportTicket {
  id: Uuid;
  ticketNumber: string;
  raisedByType: ActorType;
  raisedById: Uuid;
  tripId: Uuid | null;
  category: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedToAdminId: Uuid | null;
  resolution: string | null;
  resolvedAt: IsoDateTime | null;
  closedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** public.admin_users */
export interface AdminUser {
  id: Uuid;
  fullName: string;
  email: string;
  phone: string | null;
  role: AdminRole;
  cityScope: string[] | null;
  isActive: boolean;
  lastLoginAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

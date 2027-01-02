import type { AdminPermission } from '@sawaari/shared';

/**
 * The console's map.
 *
 * Each entry names the permissions a role needs to see it, taken from the same
 * table the API guard uses — so the sidebar cannot offer a screen the server
 * would refuse. `tracker` records which go-live task builds the screen out, so
 * a placeholder says what it is waiting for instead of pretending to be done.
 */
export interface NavItem {
  to: string;
  label: string;
  group: 'Operations' | 'Fleet' | 'Money' | 'Admin';
  permissions: AdminPermission[];
  /** Built and usable. Everything else renders the placeholder page. */
  ready?: boolean;
  tracker?: string;
  description?: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    to: '/live',
    label: 'Live trips',
    group: 'Operations',
    permissions: ['trips.read'],
    ready: true,
    tracker: 'OPS-03',
    description: 'Every trip in flight, with the driver’s last reported position.',
  },
  {
    to: '/trips',
    label: 'Trip search',
    group: 'Operations',
    permissions: ['trips.read'],
    ready: true,
    tracker: 'OPS-03',
    description: 'Find a trip by code, phone, name or number plate.',
  },
  {
    to: '/sos',
    label: 'SOS inbox',
    group: 'Operations',
    permissions: ['sos.read'],
    tracker: 'OPS-07',
    ready: true,
    description: 'Acknowledge and resolve panic-button alerts.',
  },
  {
    to: '/tickets',
    label: 'Support tickets',
    group: 'Operations',
    permissions: ['tickets.read'],
    tracker: 'OPS-08',
    description: 'The support queue, with assignment.',
  },
  {
    to: '/verification',
    label: 'Driver verification',
    group: 'Fleet',
    permissions: ['drivers.read'],
    ready: true,
    tracker: 'OPS-05',
    description: 'Review a driver’s documents and approve or reject the application.',
  },
  {
    to: '/drivers',
    label: 'Drivers & vehicles',
    group: 'Fleet',
    permissions: ['drivers.read'],
    ready: true,
    tracker: 'OPS-06',
    description: 'Driver and vehicle records: create, edit, suspend.',
  },
  {
    to: '/riders',
    label: 'Riders',
    group: 'Fleet',
    permissions: ['riders.read'],
    tracker: 'OPS-14',
    description: 'Rider search and profile.',
  },
  {
    to: '/pricing',
    label: 'Fare rules',
    group: 'Money',
    permissions: ['pricing.read'],
    tracker: 'OPS-10',
    description: 'Per city and vehicle type, with an effective-from date.',
  },
  {
    to: '/surge',
    label: 'Surge',
    group: 'Money',
    permissions: ['pricing.read'],
    tracker: 'OPS-11',
    description: 'Zones, multipliers and time windows.',
  },
  {
    to: '/promos',
    label: 'Promo codes',
    group: 'Money',
    permissions: ['promos.read'],
    tracker: 'OPS-12',
    description: 'Create, cap and expire promotional codes.',
  },
  {
    to: '/settlements',
    label: 'Settlements',
    group: 'Money',
    permissions: ['finance.read'],
    tracker: 'OPS-13',
    description: 'What each driver is owed, and what has been paid out.',
  },
  {
    to: '/audit',
    label: 'Audit log',
    group: 'Admin',
    permissions: ['audit.read'],
    tracker: 'OPS-15',
    description: 'Every change the audit trigger recorded.',
  },
  {
    to: '/operators',
    label: 'Operators',
    group: 'Admin',
    permissions: ['admins.manage'],
    tracker: 'OPS-02',
    description: 'Console accounts, roles and city scope.',
  },
];

export const NAV_GROUPS: readonly NavItem['group'][] = ['Operations', 'Fleet', 'Money', 'Admin'];

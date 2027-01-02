import { AdminSosAlert, AdminSosCounts, AdminSosQuery, SosAlert, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface AcknowledgeSosInput {
  /** Set as app.actor_id, so the audit trigger attributes the change. */
  adminId: Uuid;
}

export interface ResolveSosRepositoryInput extends AcknowledgeSosInput {
  resolutionNote: string;
  falseAlarm: boolean;
}

export interface ISosRepository extends IDataSource<SosAlert, Uuid> {
  /**
   * The inbox. Open alerts first and oldest-open first within that, because
   * the one nobody has touched for eleven minutes is the one to answer — not
   * the one that arrived most recently.
   */
  findForAdmin(query: AdminSosQuery): Promise<AdminSosAlert[]>;

  /** One alert, hydrated the same way. Null if there is no such alert. */
  findOneForAdmin(id: Uuid): Promise<AdminSosAlert | null>;

  /** Counts over the cities the caller may see, for the header. */
  countByStatus(cities?: string[]): Promise<AdminSosCounts>;

  /**
   * Pick it up. The database refuses this on an alert that is not 'raised'
   * and refuses it without an operator id, so both implementations can let
   * those rules be what they are rather than re-deciding them.
   */
  acknowledge(id: Uuid, input: AcknowledgeSosInput): Promise<AdminSosAlert>;

  /** Close it, genuine or false alarm. The reason is required by the schema. */
  resolve(id: Uuid, input: ResolveSosRepositoryInput): Promise<AdminSosAlert>;
}

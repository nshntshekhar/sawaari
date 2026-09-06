import { Injectable } from '@nestjs/common';
import { Rating, RatingRole, SubmitRatingInput, Uuid } from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import { toInt, toIsoRequired, toMoney, toStringArray, toText } from '../../../database/row-mappers';
import { IRatingRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

@Injectable()
export class PostgresRatingRepository implements IRatingRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<Rating | null> {
    const row = await this.db.queryOne<Row>(`SELECT * FROM ratings WHERE id = $1`, [id]);
    return row ? this.toRating(row) : null;
  }

  async findAll(): Promise<Rating[]> {
    const rows = await this.db.query<Row>(`SELECT * FROM ratings ORDER BY created_at DESC LIMIT 500`);
    return rows.map((row) => this.toRating(row));
  }

  async findForTrip(tripId: Uuid, role?: RatingRole): Promise<Rating[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM ratings WHERE trip_id = $1 AND ($2::text IS NULL OR role::text = $2)`,
      [tripId, role ?? null],
    );
    return rows.map((row) => this.toRating(row));
  }

  async listForDriver(driverId: Uuid, limit: number): Promise<Rating[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM ratings WHERE driver_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [driverId, limit],
    );
    return rows.map((row) => this.toRating(row));
  }

  /**
   * The insert is all this needs to do: trg_ratings_update_aggregates
   * recomputes both the user's and the driver's averages.
   */
  async create(
    input: SubmitRatingInput & { rateeUserId: Uuid; driverId: Uuid | null },
  ): Promise<Rating> {
    const row = await this.db.queryOne<Row>(
      `INSERT INTO ratings (trip_id, role, rater_user_id, ratee_user_id, driver_id, score, tags, comment, tip_amount)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::varchar(40)[], '{}'), $8, COALESCE($9, 0))
       RETURNING *`,
      [
        input.tripId,
        input.role,
        input.raterUserId,
        input.rateeUserId,
        input.driverId,
        input.score,
        input.tags ?? null,
        input.comment ?? null,
        input.tipAmount ?? null,
      ],
    );
    return this.toRating(row as Row);
  }

  private toRating(row: Row): Rating {
    return {
      id: String(row.id),
      tripId: String(row.trip_id),
      role: row.role as RatingRole,
      raterUserId: String(row.rater_user_id),
      rateeUserId: String(row.ratee_user_id),
      driverId: toText(row.driver_id),
      score: toInt(row.score),
      tags: toStringArray(row.tags),
      comment: toText(row.comment),
      tipAmount: toMoney(row.tip_amount),
      createdAt: toIsoRequired(row.created_at),
    };
  }
}

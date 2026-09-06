import { Injectable } from '@nestjs/common';
import {
  CommissionSetting,
  FareRule,
  IsoDateTime,
  PromoCode,
  SurgeRule,
  Uuid,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  toBool,
  toInt,
  toIso,
  toIsoRequired,
  toMoney,
  toNullableStringArray,
  toNumber,
  toText,
} from '../../../database/row-mappers';
import { IPricingRepository } from '../../../common/interfaces';

const FARE_RULE_COLUMNS = `
  id, city, vehicle_type_id, base_fare, base_distance_km, per_km_rate, per_minute_rate,
  minimum_fare, waiting_charge_per_minute, free_waiting_minutes, night_surcharge_percent,
  to_char(night_start_time, 'HH24:MI') AS night_start_time,
  to_char(night_end_time,   'HH24:MI') AS night_end_time,
  platform_fee, cancellation_fee, cancellation_grace_seconds, currency,
  effective_from, effective_to, is_active`;

type Row = Record<string, unknown>;

@Injectable()
export class PostgresPricingRepository implements IPricingRepository {
  constructor(private readonly db: DatabaseService) {}

  async findFareRule(city: string, vehicleTypeId: Uuid, at?: IsoDateTime): Promise<FareRule | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${FARE_RULE_COLUMNS}
         FROM fare_rules
        WHERE lower(city) = lower($1)
          AND vehicle_type_id = $2
          AND is_active
          AND effective_from <= $3
          AND (effective_to IS NULL OR effective_to > $3)
        ORDER BY effective_from DESC
        LIMIT 1`,
      [city, vehicleTypeId, at ?? new Date().toISOString()],
    );
    return row ? this.toFareRule(row) : null;
  }

  async listFareRules(city: string, at?: IsoDateTime): Promise<FareRule[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${FARE_RULE_COLUMNS}
         FROM fare_rules
        WHERE lower(city) = lower($1)
          AND is_active
          AND effective_from <= $2
          AND (effective_to IS NULL OR effective_to > $2)`,
      [city, at ?? new Date().toISOString()],
    );
    return rows.map((row) => this.toFareRule(row));
  }

  async findCommissionSetting(
    city: string,
    vehicleTypeId: Uuid,
    at?: IsoDateTime,
  ): Promise<CommissionSetting | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT id, city, vehicle_type_id, commission_percent, min_commission, max_commission,
              gst_percent, effective_from, effective_to, is_active
         FROM commission_settings
        WHERE is_active
          AND effective_from <= $3
          AND (effective_to IS NULL OR effective_to > $3)
          AND (city IS NULL OR lower(city) = lower($1))
          AND (vehicle_type_id IS NULL OR vehicle_type_id = $2)
        ORDER BY (city IS NOT NULL) DESC, (vehicle_type_id IS NOT NULL) DESC, effective_from DESC
        LIMIT 1`,
      [city, vehicleTypeId, at ?? new Date().toISOString()],
    );
    if (!row) return null;
    return {
      id: String(row.id),
      city: toText(row.city),
      vehicleTypeId: toText(row.vehicle_type_id),
      commissionPercent: toNumber(row.commission_percent),
      minCommission: toMoney(row.min_commission),
      maxCommission: row.max_commission === null ? null : toMoney(row.max_commission),
      gstPercent: toNumber(row.gst_percent),
      effectiveFrom: toIsoRequired(row.effective_from),
      effectiveTo: toIso(row.effective_to),
      isActive: toBool(row.is_active),
    };
  }

  async findActiveSurge(
    city: string,
    vehicleTypeId: Uuid,
    at?: IsoDateTime,
  ): Promise<SurgeRule | null> {
    const row = await this.db.queryOne<Row>(
      `WITH moment AS (SELECT $3::timestamptz AS at)
       SELECT s.id, s.city, s.vehicle_type_id, s.zone_name, s.multiplier, s.day_of_week,
              to_char(s.start_time, 'HH24:MI') AS start_time,
              to_char(s.end_time,   'HH24:MI') AS end_time,
              s.reason, s.starts_at, s.ends_at, s.is_active
         FROM surge_pricing s, moment m
        WHERE s.is_active
          AND lower(s.city) = lower($1)
          AND (s.vehicle_type_id IS NULL OR s.vehicle_type_id = $2)
          AND (s.starts_at IS NULL OR s.starts_at <= m.at)
          AND (s.ends_at   IS NULL OR s.ends_at   >  m.at)
          AND (s.day_of_week IS NULL
               OR s.day_of_week = EXTRACT(DOW FROM (m.at AT TIME ZONE 'Asia/Kolkata'))::int)
          AND (
            s.start_time IS NULL OR s.end_time IS NULL
            OR (s.start_time <= s.end_time
                AND (m.at AT TIME ZONE 'Asia/Kolkata')::time >= s.start_time
                AND (m.at AT TIME ZONE 'Asia/Kolkata')::time <  s.end_time)
            OR (s.start_time > s.end_time
                AND ((m.at AT TIME ZONE 'Asia/Kolkata')::time >= s.start_time
                  OR (m.at AT TIME ZONE 'Asia/Kolkata')::time <  s.end_time))
          )
        ORDER BY (s.vehicle_type_id IS NOT NULL) DESC, s.multiplier DESC
        LIMIT 1`,
      [city, vehicleTypeId, at ?? new Date().toISOString()],
    );
    if (!row) return null;
    return {
      id: String(row.id),
      city: String(row.city),
      vehicleTypeId: toText(row.vehicle_type_id),
      zoneName: String(row.zone_name),
      multiplier: toNumber(row.multiplier, 1),
      dayOfWeek: row.day_of_week === null ? null : toInt(row.day_of_week),
      startTime: toText(row.start_time),
      endTime: toText(row.end_time),
      reason: toText(row.reason),
      startsAt: toIso(row.starts_at),
      endsAt: toIso(row.ends_at),
      isActive: toBool(row.is_active),
    };
  }

  async findPromoByCode(code: string): Promise<PromoCode | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT * FROM promo_codes WHERE code = $1::citext LIMIT 1`,
      [code],
    );
    return row ? this.toPromo(row) : null;
  }

  async findPromoById(id: Uuid): Promise<PromoCode | null> {
    const row = await this.db.queryOne<Row>(`SELECT * FROM promo_codes WHERE id = $1`, [id]);
    return row ? this.toPromo(row) : null;
  }

  private toFareRule(row: Row): FareRule {
    return {
      id: String(row.id),
      city: String(row.city),
      vehicleTypeId: String(row.vehicle_type_id),
      baseFare: toMoney(row.base_fare),
      baseDistanceKm: toNumber(row.base_distance_km),
      perKmRate: toMoney(row.per_km_rate),
      perMinuteRate: toMoney(row.per_minute_rate),
      minimumFare: toMoney(row.minimum_fare),
      waitingChargePerMinute: toMoney(row.waiting_charge_per_minute),
      freeWaitingMinutes: toInt(row.free_waiting_minutes),
      nightSurchargePercent: toNumber(row.night_surcharge_percent),
      nightStartTime: String(row.night_start_time),
      nightEndTime: String(row.night_end_time),
      platformFee: toMoney(row.platform_fee),
      cancellationFee: toMoney(row.cancellation_fee),
      cancellationGraceSeconds: toInt(row.cancellation_grace_seconds),
      currency: String(row.currency),
      effectiveFrom: toIsoRequired(row.effective_from),
      effectiveTo: toIso(row.effective_to),
      isActive: toBool(row.is_active),
    };
  }

  private toPromo(row: Row): PromoCode {
    return {
      id: String(row.id),
      code: String(row.code),
      title: String(row.title),
      description: toText(row.description),
      discountType: row.discount_type as PromoCode['discountType'],
      discountValue: toNumber(row.discount_value),
      maxDiscountAmount: row.max_discount_amount === null ? null : toMoney(row.max_discount_amount),
      minFareAmount: toMoney(row.min_fare_amount),
      applicableCities: toNullableStringArray(row.applicable_cities),
      applicableVehicleTypeIds: toNullableStringArray(row.applicable_vehicle_type_ids),
      firstRideOnly: toBool(row.first_ride_only),
      usageLimitTotal: row.usage_limit_total === null ? null : toInt(row.usage_limit_total),
      usageLimitPerUser: toInt(row.usage_limit_per_user, 1),
      timesUsed: toInt(row.times_used),
      validFrom: toIsoRequired(row.valid_from),
      validTo: toIsoRequired(row.valid_to),
      isActive: toBool(row.is_active),
    };
  }
}

import type { IsoDateTime, Money, Uuid } from './common';
import type { PaymentMethod, PaymentStatus } from './enums';

/** public.payments */
export interface Payment {
  id: Uuid;
  tripId: Uuid;
  riderId: Uuid;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: Money;
  gateway: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  upiVpa: string | null;
  cardLast4: string | null;
  collectedByDriver: boolean;
  failureReason: string | null;
  refundAmount: Money;
  refundedAt: IsoDateTime | null;
  paidAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface CreatePaymentInput {
  tripId: Uuid;
  riderId: Uuid;
  method: PaymentMethod;
  amount: Money;
  collectedByDriver?: boolean;
}

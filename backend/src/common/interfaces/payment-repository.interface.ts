import { CreatePaymentInput, Payment, PaymentStatus, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IPaymentRepository extends IDataSource<Payment, Uuid> {
  findForTrip(tripId: Uuid): Promise<Payment[]>;
  create(input: CreatePaymentInput): Promise<Payment>;
  setStatus(id: Uuid, status: PaymentStatus, failureReason?: string | null): Promise<Payment>;
}

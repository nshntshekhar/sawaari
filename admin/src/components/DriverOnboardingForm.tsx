import { useState } from 'react';
import { isValidRegistrationNumber } from '@sawaari/shared';
import type { AdminDriver, CreateDriverInput } from '@sawaari/shared';
import { useCreateDriver, useVehicleTypes } from '../hooks/useDrivers';
import { describe } from './states';

interface Props {
  /** The cities this operator covers; they cannot onboard outside them. */
  cities: string[];
  onCreated: (driver: AdminDriver) => void;
  onCancel: () => void;
}

const PHONE = /^\+91[6-9]\d{9}$/;

/**
 * Putting a driver on the books.
 *
 * This is the only way onto the platform. There is no signup, and OTP sign-in
 * refuses a phone it does not know — so until this form is filled in, the
 * person does not exist and cannot log into the driver app at all. That is
 * worth knowing while reading it: the phone number here is not a contact
 * detail, it is the account.
 *
 * Three groups, in the order somebody reads them off the papers in front of
 * them: the person, their licence, their vehicle. Payout details are last and
 * optional, because they are usually sorted out after the driver is approved
 * and chasing them up front stalls the onboarding.
 *
 * The driver lands at "ready to review", never verified. Whoever types this
 * is not the person who decides they are fit to drive.
 */
export function DriverOnboardingForm({ cities, onCreated, onCancel }: Props): JSX.Element {
  const create = useCreateDriver();
  const types = useVehicleTypes();

  const [form, setForm] = useState({
    fullName: '',
    phone: '+91',
    email: '',
    city: cities[0] ?? '',
    district: '',
    state: 'Bihar',
    pincode: '',
    addressLine: '',
    dateOfBirth: '',
    licenseNumber: '',
    licenseExpiry: '',
    aadhaarLast4: '',
    upiId: '',
    bankAccountName: '',
    bankAccountLast4: '',
    bankIfsc: '',
    vehicleTypeId: '',
    registrationNumber: '',
    make: '',
    model: '',
    colour: '',
    manufactureYear: '',
    rcNumber: '',
    rcExpiry: '',
    insurancePolicyNumber: '',
    insuranceExpiry: '',
    permitNumber: '',
    permitExpiry: '',
    fitnessExpiry: '',
    pucExpiry: '',
  });

  function set<K extends keyof typeof form>(key: K, value: string): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const phoneOk = PHONE.test(form.phone);
  const plateOk =
    form.registrationNumber === '' || isValidRegistrationNumber(form.registrationNumber);
  const ready =
    form.fullName.trim().length >= 2 &&
    phoneOk &&
    form.city.trim() !== '' &&
    form.licenseNumber.trim() !== '' &&
    form.licenseExpiry !== '' &&
    form.vehicleTypeId !== '' &&
    form.registrationNumber !== '' &&
    plateOk;

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const input: CreateDriverInput = {
      fullName: form.fullName.trim(),
      phone: form.phone.trim(),
      email: form.email || null,
      city: form.city.trim(),
      district: form.district || null,
      state: form.state || null,
      pincode: form.pincode || null,
      addressLine: form.addressLine || null,
      dateOfBirth: form.dateOfBirth || null,
      licenseNumber: form.licenseNumber.trim(),
      licenseExpiry: form.licenseExpiry,
      aadhaarLast4: form.aadhaarLast4 || null,
      upiId: form.upiId || null,
      bankAccountName: form.bankAccountName || null,
      bankAccountLast4: form.bankAccountLast4 || null,
      bankIfsc: form.bankIfsc || null,
      vehicle: {
        vehicleTypeId: form.vehicleTypeId,
        registrationNumber: form.registrationNumber,
        make: form.make || null,
        model: form.model || null,
        colour: form.colour || null,
        manufactureYear: form.manufactureYear ? Number(form.manufactureYear) : null,
        rcNumber: form.rcNumber || null,
        rcExpiry: form.rcExpiry || null,
        insurancePolicyNumber: form.insurancePolicyNumber || null,
        insuranceExpiry: form.insuranceExpiry || null,
        permitNumber: form.permitNumber || null,
        permitExpiry: form.permitExpiry || null,
        fitnessExpiry: form.fitnessExpiry || null,
        pucExpiry: form.pucExpiry || null,
      },
    };

    create.mutate(input, { onSuccess: onCreated });
  }

  return (
    <form className="card onboarding" onSubmit={submit}>
      <header className="record__head">
        <div>
          <h2 className="record__name">Add a driver</h2>
          <p className="record__meta">
            They will appear in the verification queue as “ready to review”. Somebody still has
            to check the papers before they can drive.
          </p>
        </div>
      </header>

      {create.error ? (
        <p className="record__banner record__banner--danger">{describe(create.error).detail}</p>
      ) : null}

      <h3 className="section-title">The person</h3>
      <div className="record__grid">
        <Text label="Full name" value={form.fullName} onChange={(v) => set('fullName', v)} required />
        <label className="field">
          <span className="field__label">
            Phone<span aria-hidden="true"> *</span>
          </span>
          <input
            className="input mono"
            required
            value={form.phone}
            placeholder="+919431012345"
            aria-invalid={form.phone !== '+91' && !phoneOk}
            onChange={(event) => set('phone', event.target.value.replace(/[\s-]/g, ''))}
          />
          <span className={form.phone !== '+91' && !phoneOk ? 'field__error' : 'field__hint'}>
            {form.phone !== '+91' && !phoneOk
              ? 'An Indian mobile, as +91 then ten digits starting 6–9.'
              : 'This is how they sign in to the driver app — there is no other way.'}
          </span>
        </label>
        <Text label="Email" value={form.email} onChange={(v) => set('email', v)} type="email" />
        <label className="field">
          <span className="field__label">
            City<span aria-hidden="true"> *</span>
          </span>
          {cities.length > 0 ? (
            <select
              className="input"
              required
              value={form.city}
              onChange={(event) => set('city', event.target.value)}
            >
              {cities.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="input"
              required
              value={form.city}
              onChange={(event) => set('city', event.target.value)}
            />
          )}
        </label>
        <Text label="District" value={form.district} onChange={(v) => set('district', v)} />
        <Text label="State" value={form.state} onChange={(v) => set('state', v)} />
        <Text label="Pincode" value={form.pincode} onChange={(v) => set('pincode', v)} />
        <Text label="Address" value={form.addressLine} onChange={(v) => set('addressLine', v)} />
        <Text
          label="Date of birth"
          value={form.dateOfBirth}
          onChange={(v) => set('dateOfBirth', v)}
          type="date"
        />
      </div>

      <h3 className="section-title">Licence and identity</h3>
      <div className="record__grid">
        <Text
          label="Licence number"
          value={form.licenseNumber}
          onChange={(v) => set('licenseNumber', v.toUpperCase())}
          required
        />
        <Text
          label="Licence expires"
          value={form.licenseExpiry}
          onChange={(v) => set('licenseExpiry', v)}
          type="date"
          required
        />
        <label className="field">
          <span className="field__label">Aadhaar (last four)</span>
          <input
            className="input mono"
            maxLength={4}
            value={form.aadhaarLast4}
            onChange={(event) => set('aadhaarLast4', event.target.value.replace(/\D/g, ''))}
          />
          {/* Not a policy we are choosing here — the column is char(4). */}
          <span className="field__hint">Only the last four digits are ever stored.</span>
        </label>
      </div>

      <h3 className="section-title">Their vehicle</h3>
      <p className="muted">
        Required. A driver with nothing to drive cannot be verified or dispatched, so half an
        onboarding is not worth having. They can own more than one — add the rest afterwards.
      </p>
      <div className="record__grid">
        <label className="field">
          <span className="field__label">
            Ride type<span aria-hidden="true"> *</span>
          </span>
          <select
            className="input"
            required
            value={form.vehicleTypeId}
            onChange={(event) => set('vehicleTypeId', event.target.value)}
          >
            <option value="">Choose one</option>
            {(types.data ?? []).map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">
            Number plate<span aria-hidden="true"> *</span>
          </span>
          <input
            className="input mono"
            required
            value={form.registrationNumber}
            placeholder="BR01PA1234"
            aria-invalid={!plateOk}
            onChange={(event) => set('registrationNumber', event.target.value.toUpperCase())}
          />
          {!plateOk ? (
            <span className="field__error">
              That is not a plate the database will take. Try BR01PA1234.
            </span>
          ) : null}
        </label>
        <Text label="Make" value={form.make} onChange={(v) => set('make', v)} />
        <Text label="Model" value={form.model} onChange={(v) => set('model', v)} />
        <Text label="Colour" value={form.colour} onChange={(v) => set('colour', v)} />
        <Text
          label="Year"
          value={form.manufactureYear}
          onChange={(v) => set('manufactureYear', v)}
          type="number"
        />
        <Text label="RC number" value={form.rcNumber} onChange={(v) => set('rcNumber', v)} />
        <Text label="RC expires" value={form.rcExpiry} onChange={(v) => set('rcExpiry', v)} type="date" />
        <Text
          label="Insurance policy"
          value={form.insurancePolicyNumber}
          onChange={(v) => set('insurancePolicyNumber', v)}
        />
        <Text
          label="Insurance expires"
          value={form.insuranceExpiry}
          onChange={(v) => set('insuranceExpiry', v)}
          type="date"
        />
        <Text label="Permit number" value={form.permitNumber} onChange={(v) => set('permitNumber', v)} />
        <Text
          label="Permit expires"
          value={form.permitExpiry}
          onChange={(v) => set('permitExpiry', v)}
          type="date"
        />
        <Text
          label="Fitness expires"
          value={form.fitnessExpiry}
          onChange={(v) => set('fitnessExpiry', v)}
          type="date"
        />
        <Text label="PUC expires" value={form.pucExpiry} onChange={(v) => set('pucExpiry', v)} type="date" />
      </div>

      <h3 className="section-title">Getting paid</h3>
      <p className="muted">
        Optional now — most drivers sort this out after they are approved, and chasing it up
        front stalls the onboarding.
      </p>
      <div className="record__grid">
        <Text label="UPI id" value={form.upiId} onChange={(v) => set('upiId', v)} />
        <Text
          label="Bank account name"
          value={form.bankAccountName}
          onChange={(v) => set('bankAccountName', v)}
        />
        <label className="field">
          <span className="field__label">Account (last four)</span>
          <input
            className="input mono"
            maxLength={4}
            value={form.bankAccountLast4}
            onChange={(event) => set('bankAccountLast4', event.target.value.replace(/\D/g, ''))}
          />
        </label>
        <Text
          label="IFSC"
          value={form.bankIfsc}
          onChange={(v) => set('bankIfsc', v.toUpperCase())}
        />
      </div>

      <div className="record__buttons">
        <button type="submit" className="button" disabled={!ready || create.isPending}>
          {create.isPending ? 'Adding…' : 'Add driver'}
        </button>
        <button type="button" className="button button--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Text({
  label,
  value,
  onChange,
  type = 'text',
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
}): JSX.Element {
  return (
    <label className="field">
      <span className="field__label">
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </span>
      <input
        className="input"
        type={type}
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

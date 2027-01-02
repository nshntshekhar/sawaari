import { useState } from 'react';
import { isValidRegistrationNumber } from '@sawaari/shared';
import type { AdminDriverVehicle, Uuid, VehicleInput } from '@sawaari/shared';
import { useAddVehicle, useUpdateVehicle, useVehicleTypes } from '../hooks/useDrivers';
import { describe } from './states';

interface Props {
  driverId: Uuid;
  /** Absent when adding. */
  vehicle?: AdminDriverVehicle;
  onDone: () => void;
  onCancel: () => void;
}

/**
 * Add or edit one vehicle.
 *
 * The same form either way, because the fields are the same and an operator
 * should not have to learn two. The plate is checked here against the exact
 * pattern the schema's `vehicles_regno_format_chk` uses, so a typo is caught
 * under the box rather than coming back as a constraint violation.
 *
 * Every expiry date is optional. The schema leaves them nullable — a permit
 * on a two-wheeler, for instance, is not a thing — and the verification queue
 * is where a missing one becomes somebody's problem. Recording a date nobody
 * has checked would be worse than leaving it blank.
 */
export function VehicleForm({ driverId, vehicle, onDone, onCancel }: Props): JSX.Element {
  const types = useVehicleTypes();
  const add = useAddVehicle();
  const update = useUpdateVehicle();
  const busy = add.isPending || update.isPending;
  const failure = add.error ?? update.error ?? null;

  const [form, setForm] = useState({
    vehicleTypeId: vehicle?.vehicleTypeId ?? '',
    registrationNumber: vehicle?.registrationNumber ?? '',
    make: vehicle?.make ?? '',
    model: vehicle?.model ?? '',
    colour: vehicle?.colour ?? '',
    manufactureYear: vehicle?.manufactureYear ? String(vehicle.manufactureYear) : '',
    rcNumber: vehicle?.rcNumber ?? '',
    rcExpiry: vehicle?.rcExpiry ?? '',
    insurancePolicyNumber: vehicle?.insurancePolicyNumber ?? '',
    insuranceExpiry: vehicle?.insuranceExpiry ?? '',
    permitNumber: vehicle?.permitNumber ?? '',
    permitExpiry: vehicle?.permitExpiry ?? '',
    fitnessExpiry: vehicle?.fitnessExpiry ?? '',
    pucExpiry: vehicle?.pucExpiry ?? '',
  });

  function set<K extends keyof typeof form>(key: K, value: string): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const plateOk = form.registrationNumber === '' || isValidRegistrationNumber(form.registrationNumber);
  const ready = Boolean(form.vehicleTypeId) && form.registrationNumber !== '' && plateOk;

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const input: VehicleInput = {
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
    };

    if (vehicle) {
      update.mutate({ id: driverId, vehicleId: vehicle.id, input }, { onSuccess: onDone });
    } else {
      add.mutate({ id: driverId, input }, { onSuccess: onDone });
    }
  }

  return (
    <form className="vehicle-form" onSubmit={submit}>
      <h4 className="vehicle-form__title">{vehicle ? 'Edit vehicle' : 'New vehicle'}</h4>

      {failure ? <p className="record__banner record__banner--danger">{describe(failure).detail}</p> : null}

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

      <div className="record__buttons">
        <button type="submit" className="button" disabled={!ready || busy}>
          {busy ? 'Saving…' : vehicle ? 'Save vehicle' : 'Add vehicle'}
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}): JSX.Element {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input
        className="input"
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

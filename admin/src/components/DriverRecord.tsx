import { useState } from 'react';
import { MIN_SUSPENSION_REASON_LENGTH } from '@sawaari/shared';
import type { AdminDriver, AdminDriverVehicle, UpdateDriverInput } from '@sawaari/shared';
import {
  useReinstateDriver,
  useRetireVehicle,
  useSuspendDriver,
  useUpdateDriver,
} from '../hooks/useDrivers';
import { DocumentList } from './DocumentList';
import { VehicleForm } from './VehicleForm';
import { describe } from './states';
import { formatDate, formatDateTime, formatDay } from '../lib/time';

interface Props {
  driver: AdminDriver;
  mayWrite: boolean;
}

/**
 * One driver's record.
 *
 * Reading comes first and editing is opt-in, because nine times in ten an
 * operator opens this with somebody on the telephone and wants a number, not
 * a form. The edit button turns the same fields into inputs in place rather
 * than opening a second screen, so nobody loses their place in the list.
 *
 * Suspension is kept at the bottom, behind its own panel and its own reason
 * box. It is the one action here that stops a person earning, and it should
 * not sit a mis-click away from "save".
 */
export function DriverRecord({ driver, mayWrite }: Props): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [addingVehicle, setAddingVehicle] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);

  const update = useUpdateDriver();
  const suspend = useSuspendDriver();
  const reinstate = useReinstateDriver();
  const retire = useRetireVehicle();

  const suspended = driver.verificationStatus === 'suspended';
  const onTrip = driver.availability === 'on_trip';
  const reasonLongEnough = reason.trim().length >= MIN_SUSPENSION_REASON_LENGTH;

  const failure =
    update.error ?? suspend.error ?? reinstate.error ?? retire.error ?? null;

  return (
    <div className="record">
      <div className="card">
        <header className="record__head">
          <div>
            <h2 className="record__name">{driver.fullName}</h2>
            <p className="record__meta">
              <a className="record__phone" href={`tel:${driver.phone}`}>
                {driver.phone}
              </a>
              {' · '}
              {driver.city}
              {' · joined '}
              {formatDay(driver.createdAt)}
            </p>
          </div>
          {mayWrite && !editing ? (
            <button type="button" className="button button--secondary" onClick={() => setEditing(true)}>
              Edit details
            </button>
          ) : null}
        </header>

        {suspended ? (
          <p className="record__banner record__banner--danger">
            <strong>Suspended</strong>
            {driver.suspendedAt ? ` on ${formatDateTime(driver.suspendedAt)}` : ''}
            {driver.suspendedByAdminName ? ` by ${driver.suspendedByAdminName}` : ''}.{' '}
            {driver.suspensionReason}
          </p>
        ) : null}

        {driver.rejectionReason && !suspended ? (
          <p className="record__banner record__banner--warning">
            <strong>Rejected:</strong> {driver.rejectionReason}
          </p>
        ) : null}

        {failure ? <p className="record__banner record__banner--danger">{describe(failure).detail}</p> : null}

        {editing ? (
          <DetailsForm
            driver={driver}
            busy={update.isPending}
            onCancel={() => {
              update.reset();
              setEditing(false);
            }}
            onSave={(input) => {
              update.mutate(
                { id: driver.id, input },
                { onSuccess: () => setEditing(false) },
              );
            }}
          />
        ) : (
          <DetailsView driver={driver} />
        )}
      </div>

      <div className="card">
        <div className="record__section-head">
          <h3 className="section-title">Vehicles</h3>
          {mayWrite && !addingVehicle ? (
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setAddingVehicle(true)}
            >
              Add a vehicle
            </button>
          ) : null}
        </div>

        {addingVehicle ? (
          <VehicleForm
            driverId={driver.id}
            onDone={() => setAddingVehicle(false)}
            onCancel={() => setAddingVehicle(false)}
          />
        ) : null}

        {driver.vehicles.length === 0 && !addingVehicle ? (
          <p className="muted">
            No vehicle on file. A driver with nothing to drive cannot be verified or dispatched.
          </p>
        ) : null}

        <ul className="record__vehicles">
          {driver.vehicles.map((vehicle) =>
            editingVehicleId === vehicle.id ? (
              <li key={vehicle.id}>
                <VehicleForm
                  driverId={driver.id}
                  vehicle={vehicle}
                  onDone={() => setEditingVehicleId(null)}
                  onCancel={() => setEditingVehicleId(null)}
                />
              </li>
            ) : (
              <li key={vehicle.id} className="record__vehicle">
                <div>
                  <p className="record__vehicle-plate mono">{vehicle.registrationNumber}</p>
                  <p className="cell-sub">
                    {vehicle.vehicleTypeName}
                    {vehicle.make ? ` · ${vehicle.make}` : ''}
                    {vehicle.model ? ` ${vehicle.model}` : ''}
                    {vehicle.colour ? ` · ${vehicle.colour}` : ''}
                    {vehicle.manufactureYear ? ` · ${vehicle.manufactureYear}` : ''}
                  </p>
                </div>
                <div className="record__vehicle-side">
                  {vehicle.isActive ? (
                    <span className="pill pill--success">Driving this one</span>
                  ) : (
                    <span className={`pill pill--${vehicle.status === 'active' ? 'neutral' : 'warning'}`}>
                      {vehicle.status === 'active' ? 'Available' : vehicle.status}
                    </span>
                  )}
                  {mayWrite ? (
                    <div className="record__vehicle-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setEditingVehicleId(vehicle.id)}
                      >
                        Edit
                      </button>
                      {!vehicle.isActive && vehicle.status === 'active' ? (
                        <button
                          type="button"
                          className="link-button"
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate({ id: driver.id, input: { activeVehicleId: vehicle.id } })
                          }
                        >
                          Make active
                        </button>
                      ) : null}
                      {!vehicle.isActive && vehicle.status === 'active' ? (
                        <button
                          type="button"
                          className="link-button link-button--danger"
                          disabled={retire.isPending}
                          onClick={() => retire.mutate({ id: driver.id, vehicleId: vehicle.id })}
                        >
                          Retire
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            ),
          )}
        </ul>
      </div>

      <div className="card">
        <h3 className="section-title">Documents</h3>
        <DocumentList documents={driver.documents} />
      </div>

      {mayWrite ? (
        <div className="card record__danger">
          <h3 className="section-title">
            {suspended ? 'Put them back on the road' : 'Take them off the road'}
          </h3>

          {suspended ? (
            <>
              <p className="muted">
                Reinstating clears the reason above, so nobody carries a stale accusation. It
                does not put them online — they do that themselves from the driver app.
              </p>
              <button
                type="button"
                className="button"
                disabled={reinstate.isPending}
                onClick={() => reinstate.mutate(driver.id)}
              >
                {reinstate.isPending ? 'Reinstating…' : 'Reinstate'}
              </button>
            </>
          ) : driver.verificationStatus !== 'verified' ? (
            <p className="muted">
              Only a verified driver can be suspended — this one is{' '}
              {driver.verificationStatus.replace('_', ' ')}, so there is nothing to suspend. Use
              the verification queue to reject them instead.
            </p>
          ) : onTrip ? (
            // Said plainly rather than hidden behind a disabled button with
            // no explanation: there is a rider in the vehicle right now.
            <p className="muted">
              This driver is on a trip. End that ride before suspending them — a rider is in the
              vehicle.
            </p>
          ) : !suspending ? (
            <>
              <p className="muted">
                Takes them offline immediately and stops anything being dispatched to them. The
                reason is kept permanently and read back long afterwards.
              </p>
              <button
                type="button"
                className="button button--danger"
                onClick={() => setSuspending(true)}
              >
                Suspend this driver
              </button>
            </>
          ) : (
            <div className="record__suspend">
              <label className="field">
                <span className="field__label">Why are they being suspended?</span>
                <textarea
                  className="input record__textarea"
                  rows={3}
                  value={reason}
                  placeholder="Three rider complaints about refusing the metered fare in one week."
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <p className="muted">
                At least {MIN_SUSPENSION_REASON_LENGTH} characters. Your name is recorded with it.
              </p>
              <div className="record__buttons">
                <button
                  type="button"
                  className="button button--danger"
                  disabled={!reasonLongEnough || suspend.isPending}
                  onClick={() =>
                    suspend.mutate(
                      { id: driver.id, reason: reason.trim() },
                      {
                        onSuccess: () => {
                          setSuspending(false);
                          setReason('');
                        },
                      },
                    )
                  }
                >
                  {suspend.isPending ? 'Suspending…' : 'Confirm suspension'}
                </button>
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => {
                    setSuspending(false);
                    setReason('');
                    suspend.reset();
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function DetailsView({ driver }: { driver: AdminDriver }): JSX.Element {
  return (
    <dl className="record__facts">
      <Fact label="Status" value={driver.verificationStatus.replace('_', ' ')} />
      <Fact label="Availability" value={driver.availability.replace('_', ' ')} />
      <Fact label="Licence" value={driver.licenseNumber} mono />
      <Fact label="Licence expires" value={formatDate(driver.licenseExpiry)} />
      <Fact
        label="Aadhaar"
        value={
          driver.aadhaarLast4
            ? `•••• ${driver.aadhaarLast4}${driver.aadhaarVerified ? ' (checked)' : ' (not checked)'}`
            : 'Not on file'
        }
      />
      <Fact label="Email" value={driver.email ?? 'Not on file'} />
      <Fact
        label="Address"
        value={
          [driver.addressLine, driver.district, driver.state, driver.pincode]
            .filter(Boolean)
            .join(', ') || 'Not on file'
        }
      />
      <Fact label="Date of birth" value={driver.dateOfBirth ? formatDate(driver.dateOfBirth) : 'Not on file'} />
      <Fact label="UPI" value={driver.upiId ?? 'Not on file'} mono />
      <Fact
        label="Bank"
        value={driver.bankAccountLast4 ? `•••• ${driver.bankAccountLast4}` : 'Not on file'}
      />
      <Fact label="Rating" value={`${driver.ratingAverage.toFixed(2)} over ${driver.totalTrips} trips`} />
      <Fact
        label="Verified"
        value={
          driver.verifiedAt
            ? `${formatDateTime(driver.verifiedAt)}${driver.verifiedByAdminName ? ` by ${driver.verifiedByAdminName}` : ''}`
            : 'Not yet'
        }
      />
    </dl>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }): JSX.Element {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={mono ? 'mono' : undefined}>{value}</dd>
    </div>
  );
}

/**
 * The editable half.
 *
 * Only fields that actually changed are sent, so a PATCH never rewrites a
 * value somebody else edited in the meantime just because it was on screen.
 */
function DetailsForm({
  driver,
  busy,
  onSave,
  onCancel,
}: {
  driver: AdminDriver;
  busy: boolean;
  onSave: (input: UpdateDriverInput) => void;
  onCancel: () => void;
}): JSX.Element {
  const [form, setForm] = useState({
    fullName: driver.fullName,
    phone: driver.phone,
    email: driver.email ?? '',
    city: driver.city,
    district: driver.district ?? '',
    state: driver.state,
    pincode: driver.pincode ?? '',
    addressLine: driver.addressLine ?? '',
    dateOfBirth: driver.dateOfBirth ?? '',
    licenseNumber: driver.licenseNumber,
    licenseExpiry: driver.licenseExpiry,
    aadhaarLast4: driver.aadhaarLast4 ?? '',
    aadhaarVerified: driver.aadhaarVerified,
    upiId: driver.upiId ?? '',
    bankAccountName: '',
    bankAccountLast4: driver.bankAccountLast4 ?? '',
    bankIfsc: '',
  });

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const input: UpdateDriverInput = {};
    const changed = <K extends keyof typeof form>(key: K, was: unknown): boolean =>
      form[key] !== (was ?? '');

    if (changed('fullName', driver.fullName)) input.fullName = form.fullName;
    if (changed('phone', driver.phone)) input.phone = form.phone;
    if (changed('email', driver.email)) input.email = form.email || null;
    if (changed('city', driver.city)) input.city = form.city;
    if (changed('district', driver.district)) input.district = form.district || null;
    if (changed('state', driver.state)) input.state = form.state;
    if (changed('pincode', driver.pincode)) input.pincode = form.pincode || null;
    if (changed('addressLine', driver.addressLine)) input.addressLine = form.addressLine || null;
    if (changed('dateOfBirth', driver.dateOfBirth)) input.dateOfBirth = form.dateOfBirth || null;
    if (changed('licenseNumber', driver.licenseNumber)) input.licenseNumber = form.licenseNumber;
    if (changed('licenseExpiry', driver.licenseExpiry)) input.licenseExpiry = form.licenseExpiry;
    if (changed('aadhaarLast4', driver.aadhaarLast4)) input.aadhaarLast4 = form.aadhaarLast4 || null;
    if (form.aadhaarVerified !== driver.aadhaarVerified) input.aadhaarVerified = form.aadhaarVerified;
    if (changed('upiId', driver.upiId)) input.upiId = form.upiId || null;
    // Bank name and IFSC are write-only on this screen: the API never returns
    // them, so an empty box means "not shown", not "clear it".
    if (form.bankAccountName) input.bankAccountName = form.bankAccountName;
    if (changed('bankAccountLast4', driver.bankAccountLast4)) {
      input.bankAccountLast4 = form.bankAccountLast4 || null;
    }
    if (form.bankIfsc) input.bankIfsc = form.bankIfsc;

    onSave(input);
  }

  return (
    <form className="record__form" onSubmit={submit}>
      <div className="record__grid">
        <Text label="Name" value={form.fullName} onChange={(v) => set('fullName', v)} required />
        <Text label="Phone" value={form.phone} onChange={(v) => set('phone', v)} required />
        <Text label="Email" value={form.email} onChange={(v) => set('email', v)} type="email" />
        <Text label="City" value={form.city} onChange={(v) => set('city', v)} required />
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
        <Text
          label="Licence number"
          value={form.licenseNumber}
          onChange={(v) => set('licenseNumber', v)}
          required
        />
        <Text
          label="Licence expires"
          value={form.licenseExpiry}
          onChange={(v) => set('licenseExpiry', v)}
          type="date"
          required
        />
        <Text
          label="Aadhaar (last four)"
          value={form.aadhaarLast4}
          onChange={(v) => set('aadhaarLast4', v)}
        />
        <Text label="UPI id" value={form.upiId} onChange={(v) => set('upiId', v)} />
        <Text
          label="Bank account name"
          value={form.bankAccountName}
          onChange={(v) => set('bankAccountName', v)}
          placeholder="Leave blank to keep"
        />
        <Text
          label="Account (last four)"
          value={form.bankAccountLast4}
          onChange={(v) => set('bankAccountLast4', v)}
        />
        <Text
          label="IFSC"
          value={form.bankIfsc}
          onChange={(v) => set('bankIfsc', v)}
          placeholder="Leave blank to keep"
        />
      </div>

      <label className="record__check">
        <input
          type="checkbox"
          checked={form.aadhaarVerified}
          onChange={(event) => set('aadhaarVerified', event.target.checked)}
        />
        <span>Aadhaar last four checked against the card</span>
      </label>

      <div className="record__buttons">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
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
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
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
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export type { AdminDriverVehicle };

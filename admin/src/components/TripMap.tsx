import { Fragment, useEffect, useMemo } from 'react';
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import type { LatLngBoundsExpression, LatLngExpression } from 'leaflet';
import type { AdminTrip, TripLocation } from '@sawaari/shared';
import { env } from '../config/env';
import { formatAge, formatIstTime } from '../lib/time';
import { statusLabel } from './StatusPill';
import 'leaflet/dist/leaflet.css';
import './trip-map.css';

/**
 * The live board's map.
 *
 * Markers are drawn with CircleMarker rather than Leaflet's default icon on
 * purpose: the default pulls PNGs through the bundler, which breaks in builds
 * and gives no control over colour. Circles are vector, styled from the design
 * tokens, and legible at the zoom an ops team actually uses.
 *
 * Tiles come from whatever VITE_MAP_TILE_URL points at. OpenStreetMap's own
 * tiles are the default and are fine for development; a production console
 * needs a provider with a usage agreement — that is MAP-01 in the tracker.
 */

/** Patna, when there is nothing to centre on. */
const FALLBACK_CENTRE: LatLngExpression = [25.6127, 85.1445];

/*
 * Hex rather than var(--token): Leaflet writes these into SVG presentation
 * attributes, where custom-property support is inconsistent. They mirror
 * styles/tokens.css and must be changed in both places.
 */
const STATUS_COLOUR: Record<string, string> = {
  requested: '#e0930a', // --warning
  accepted: '#2f6fed', // --info
  arrived: '#0c6b4e', // --brand-600
  in_progress: '#1b9c6b', // --success
};

const INK_500 = '#6b7c75';

/** The route actually driven, distinct from the intended straight line. */
const TRAIL_COLOUR = '#2f6fed'; // --info

interface TripMapProps {
  trips: readonly AdminTrip[];
  selectedTripId?: string | null;
  onSelect?: (tripId: string) => void;
  /**
   * The driver's recorded positions, drawn as the route actually taken. The
   * straight pickup-to-drop line is what was intended; this is what happened,
   * which is the whole reason an operator opens a finished trip.
   */
  trail?: readonly TripLocation[];
  /**
   * How far the initial fit may zoom in. The live board keeps this low so a
   * city's worth of trips stays on screen; one trip on its own detail page
   * wants to fill the canvas.
   */
  fitMaxZoom?: number;
}

export function TripMap({
  trips,
  selectedTripId,
  onSelect,
  trail,
  fitMaxZoom = 15,
}: TripMapProps): JSX.Element {
  const trailPoints = useMemo<LatLngExpression[]>(
    () => (trail ?? []).map((point) => [point.location.latitude, point.location.longitude]),
    [trail],
  );

  const points = useMemo(
    () => [
      ...trips.flatMap((trip) => {
        const coords: LatLngExpression[] = [
          [trip.pickupLocation.latitude, trip.pickupLocation.longitude],
          [trip.dropLocation.latitude, trip.dropLocation.longitude],
        ];
        if (trip.driverLocation) {
          coords.push([trip.driverLocation.latitude, trip.driverLocation.longitude]);
        }
        return coords;
      }),
      ...trailPoints,
    ],
    [trips, trailPoints],
  );

  return (
    <div className="trip-map">
      <MapContainer
        center={FALLBACK_CENTRE}
        zoom={12}
        scrollWheelZoom
        className="trip-map__canvas"
        // Leaflet needs an explicit attribution target; ours is in the footer.
        attributionControl={false}
      >
        <TileLayer url={env.mapTileUrl} attribution={env.mapAttribution} maxZoom={19} />
        <FitToTrips points={points} maxZoom={fitMaxZoom} />

        {trailPoints.length > 1 ? (
          <Polyline
            positions={trailPoints}
            pathOptions={{ color: TRAIL_COLOUR, weight: 4, opacity: 0.85 }}
          />
        ) : null}

        {/*
          * One dot per recorded position, small enough not to swamp the line.
          * Each carries its own time and speed, because "where was the driver
          * at 09:23" is the question these rows exist to answer.
          */}
        {(trail ?? []).map((point) => (
          <CircleMarker
            key={point.id}
            center={[point.location.latitude, point.location.longitude]}
            radius={3}
            pathOptions={{
              color: TRAIL_COLOUR,
              fillColor: '#fff',
              fillOpacity: 1,
              weight: 1.5,
            }}
          >
            <Popup>
              {formatIstTime(point.recordedAt)}
              <br />
              {point.speedKmph === null ? 'Speed not reported' : `${point.speedKmph} km/h`}
            </Popup>
          </CircleMarker>
        ))}

        {trips.map((trip) => {
          const selected = trip.id === selectedTripId;
          const colour = STATUS_COLOUR[trip.status] ?? INK_500;
          const pickup: LatLngExpression = [
            trip.pickupLocation.latitude,
            trip.pickupLocation.longitude,
          ];
          const drop: LatLngExpression = [trip.dropLocation.latitude, trip.dropLocation.longitude];
          const driver: LatLngExpression | null = trip.driverLocation
            ? [trip.driverLocation.latitude, trip.driverLocation.longitude]
            : null;

          return (
            <Fragment key={trip.id}>
              <Polyline
                positions={driver ? [driver, pickup, drop] : [pickup, drop]}
                pathOptions={{
                  color: colour,
                  weight: selected ? 4 : 2,
                  opacity: selected ? 0.9 : 0.35,
                  dashArray: driver ? undefined : '6 6',
                }}
              />

              <CircleMarker
                center={pickup}
                radius={selected ? 7 : 5}
                pathOptions={{ color: colour, fillColor: '#fff', fillOpacity: 1, weight: 3 }}
                eventHandlers={onSelect ? { click: () => onSelect(trip.id) } : {}}
              >
                <Popup>
                  <strong>{trip.tripCode}</strong>
                  <br />
                  Pickup — {trip.pickupAddress}
                </Popup>
              </CircleMarker>

              <CircleMarker
                center={drop}
                radius={4}
                pathOptions={{ color: 'var(--ink-500)', fillColor: 'var(--ink-500)', fillOpacity: 1, weight: 1 }}
              >
                <Popup>
                  <strong>{trip.tripCode}</strong>
                  <br />
                  Drop — {trip.dropAddress}
                </Popup>
              </CircleMarker>

              {driver ? (
                <CircleMarker
                  center={driver}
                  radius={selected ? 10 : 7}
                  pathOptions={{ color: '#fff', fillColor: colour, fillOpacity: 1, weight: 2 }}
                  eventHandlers={onSelect ? { click: () => onSelect(trip.id) } : {}}
                >
                  <Popup>
                    <strong>{trip.driver?.fullName ?? 'Driver'}</strong>
                    <br />
                    {trip.tripCode} · {statusLabel(trip.status)}
                    <br />
                    {trip.driverLocationUpdatedAt
                      ? `Position ${formatAge(trip.driverLocationUpdatedAt)}`
                      : 'No position reported'}
                  </Popup>
                </CircleMarker>
              ) : null}
            </Fragment>
          );
        })}
      </MapContainer>

      <p className="trip-map__attribution">{env.mapAttribution}</p>
    </div>
  );
}

/** Keeps every trip in view as the board changes. */
function FitToTrips({
  points,
  maxZoom,
}: {
  points: readonly LatLngExpression[];
  maxZoom: number;
}): null {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0] as LatLngExpression, 14);
      return;
    }
    map.fitBounds(points as LatLngBoundsExpression, { padding: [36, 36], maxZoom });
  }, [map, points, maxZoom]);

  return null;
}

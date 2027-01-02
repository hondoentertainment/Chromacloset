import React, { useEffect, useMemo, useState } from 'react';
import { useCloset } from '../contexts/ClosetContext';
import { MAX_TRIP_DAYS, planTrip, type Trip, type TripWeather } from '../services/packingService';
import { loadTrip, saveTrip } from '../services/storageService';
import type { WardrobeItem } from '../types';

const WEATHER: Array<{ id: TripWeather; label: string }> = [
  { id: 'warm', label: 'Warm' },
  { id: 'mild', label: 'Mild' },
  { id: 'cold', label: 'Cold' },
  { id: 'rain', label: 'Rainy' },
];
const NEW_TRIP: Trip = { name: '', days: 4, weather: 'mild', hasEvening: false, leftOut: [], packed: [] };

/** "Navy blazer", and "White sneakers" when the type already names the color. */
const nameOf = ({ colorName, subcategory }: WardrobeItem) =>
  subcategory.toLowerCase().startsWith(colorName.toLowerCase())
    ? subcategory.charAt(0).toUpperCase() + subcategory.slice(1)
    : `${colorName} ${subcategory}`;
const card = 'rounded-[2rem] border border-white/10 bg-white/5 p-5 sm:p-6';
const field = 'mt-2 w-full rounded-xl border border-white/15 bg-slate-900 px-4 py-3 text-white';

const Swatch: React.FC<{ item: WardrobeItem }> = ({ item }) => (
  <span aria-hidden="true" className="h-8 w-8 flex-shrink-0 rounded-lg border border-white/20" style={{ backgroundColor: item.dominantColorHex }} />
);

export const TripModule: React.FC<{ onAddClothes: () => void }> = ({ onAddClothes }) => {
  const { items } = useCloset();
  const [trip, setTrip] = useState<Trip>(() => loadTrip() ?? NEW_TRIP);
  const [daysText, setDaysText] = useState(String(trip.days));
  const plan = useMemo(() => planTrip(items, trip), [items, trip]);
  const byId = new Map(items.map((item) => [item.id, item]));

  useEffect(() => {
    saveTrip(trip);
  }, [trip]);

  const change = (part: Partial<Trip>) => setTrip((current) => ({ ...current, ...part }));
  const togglePacked = (id: string) =>
    change({ packed: trip.packed.includes(id) ? trip.packed.filter((p) => p !== id) : [...trip.packed, id] });
  const leftOut = trip.leftOut.flatMap((id) => byId.get(id) ?? []);
  const listIds = plan ? [...plan.items.map((item) => item.id), ...plan.extras] : [];
  const packedCount = listIds.filter((id) => trip.packed.includes(id)).length;

  const startOver = () => {
    setTrip(NEW_TRIP);
    setDaysText(String(NEW_TRIP.days));
  };

  return (
    <div className="py-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight">Pack for a trip</h1>
        <p className="mt-2 text-slate-300">A small set of clothes from your closet that gives you a different look each day.</p>
      </div>

      <section aria-label="Your trip" className={`${card} grid gap-5 sm:grid-cols-2`}>
        <label className="text-sm font-semibold text-slate-200">
          Where to (optional)
          <input className={field} maxLength={60} value={trip.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label className="text-sm font-semibold text-slate-200">
          Days
          <input
            className={field}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TRIP_DAYS}
            value={daysText}
            onChange={(e) => {
              setDaysText(e.target.value);
              const days = Math.round(Number(e.target.value));
              if (days >= 1 && days <= MAX_TRIP_DAYS) change({ days });
            }}
            onBlur={() => setDaysText(String(trip.days))}
          />
        </label>
        <div role="group" aria-label="Weather">
          <p className="text-sm font-semibold text-slate-200">Weather</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {WEATHER.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={trip.weather === id}
                onClick={() => change({ weather: id })}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${trip.weather === id ? 'bg-white text-slate-950' : 'border border-white/15 text-slate-200 hover:bg-white/10'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-3 self-end py-2 text-sm font-semibold text-slate-200">
          <input type="checkbox" className="h-5 w-5" checked={trip.hasEvening} onChange={(e) => change({ hasEvening: e.target.checked })} />
          One dressy evening
        </label>
      </section>

      {!plan && (
        <section className={card}>
          <p className="text-slate-200">A trip needs at least one top and one bottom{leftOut.length > 0 ? '. Put something back from the list below, or add more clothes.' : ' in your closet.'}</p>
          <button type="button" onClick={onAddClothes} className="mt-4 rounded-xl bg-white px-5 py-3 font-bold text-slate-950 hover:bg-slate-200">
            Add clothes
          </button>
        </section>
      )}

      {plan && (
        <>
          <p role="status" className="text-lg text-white">
            <strong>{plan.items.length} {plan.items.length === 1 ? 'piece' : 'pieces'}</strong> for {trip.days} {trip.days === 1 ? 'day' : 'days'}
            {trip.name.trim() && ` in ${trip.name.trim()}`}, enough for {plan.pairCount} {plan.pairCount === 1 ? 'look' : 'different looks'}.
          </p>
          {plan.notes.length > 0 && (
            <ul className="space-y-1 rounded-2xl border border-amber-300/30 bg-amber-400/10 px-5 py-3 text-sm text-amber-100">
              {plan.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          )}

          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            <section aria-labelledby="pack-list" className={card}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="pack-list" className="text-xl font-bold text-white">Packing list</h2>
                <span className="text-sm text-slate-300">{packedCount} of {listIds.length} packed</span>
              </div>
              <ul className="mt-4 divide-y divide-white/10">
                {plan.items.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 py-2">
                    <label className="flex min-w-0 flex-1 items-center gap-3 py-1">
                      <input type="checkbox" className="h-5 w-5 flex-shrink-0" checked={trip.packed.includes(item.id)} onChange={() => togglePacked(item.id)} />
                      <Swatch item={item} />
                      <span className={trip.packed.includes(item.id) ? 'text-slate-400 line-through' : 'text-white'}>{nameOf(item)}</span>
                    </label>
                    <button
                      type="button"
                      aria-label={`Leave out ${nameOf(item)}`}
                      onClick={() => change({ leftOut: [...trip.leftOut, item.id] })}
                      className="rounded-lg px-2 py-2 text-sm text-slate-300 underline hover:text-white"
                    >
                      Leave out
                    </button>
                  </li>
                ))}
                {plan.extras.map((extra) => (
                  <li key={extra} className="py-2">
                    <label className="flex items-center gap-3 py-1">
                      <input type="checkbox" className="h-5 w-5 flex-shrink-0" checked={trip.packed.includes(extra)} onChange={() => togglePacked(extra)} />
                      <span className={trip.packed.includes(extra) ? 'text-slate-400 line-through' : 'text-white'}>{extra}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="day-looks" className={card}>
              <h2 id="day-looks" className="text-xl font-bold text-white">What to wear when</h2>
              <ol className="mt-4 space-y-4">
                {plan.looks.map((look) => {
                  const pieces = look.itemIds.flatMap((id) => byId.get(id) ?? []);
                  return (
                    <li key={look.label}>
                      <h3 className="text-sm font-bold text-slate-200">{look.label}</h3>
                      <div className="mt-2 flex gap-2">{pieces.map((item) => <Swatch key={item.id} item={item} />)}</div>
                      <p className="mt-1 text-sm text-slate-300">{pieces.map(nameOf).join(', ')}</p>
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
        </>
      )}

      {leftOut.length > 0 && (
        <section aria-labelledby="left-out" className={card}>
          <h2 id="left-out" className="text-lg font-bold text-white">Left at home</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {leftOut.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => change({ leftOut: trip.leftOut.filter((id) => id !== item.id) })}
                className="rounded-full border border-white/15 px-4 py-2 text-sm text-slate-200 hover:bg-white/10"
              >
                Put back {nameOf(item)}
              </button>
            ))}
          </div>
        </section>
      )}

      <button type="button" onClick={startOver} className="text-sm text-slate-300 underline hover:text-white">
        Start a new trip
      </button>
    </div>
  );
};

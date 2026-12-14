'use client';

// Tick the exact IMEIs that move; parent keeps the selected list (and sets qty = selected.length).
export default function ImeiPicker({ imeis = [], selected = [], onChange }) {
  const toggle = (i) => onChange(selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i]);
  return (
    <div className="flex flex-wrap gap-2 mt-2">
      {imeis.map((i) => (
        <label key={i} className={`text-xs font-mono px-2 py-1 rounded-lg border cursor-pointer ${selected.includes(i) ? 'bg-primary-blue text-white border-primary-blue' : 'bg-white border-card-border'}`}>
          <input type="checkbox" className="hidden" checked={selected.includes(i)} onChange={() => toggle(i)} />
          {i}
        </label>
      ))}
    </div>
  );
}

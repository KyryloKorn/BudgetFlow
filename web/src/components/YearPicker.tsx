const thisYear = new Date().getFullYear();
const years = Array.from({ length: 6 }, (_, index) => thisYear + 1 - index);

export function YearPicker({ value, onChange }: { value: number; onChange: (year: number) => void }) {
  return (
    <select aria-label="Year" value={value} onChange={(event) => onChange(Number(event.target.value))} className="input w-auto">
      {years.map((year) => (
        <option key={year} value={year}>{year}</option>
      ))}
    </select>
  );
}

export const currentYear = thisYear;

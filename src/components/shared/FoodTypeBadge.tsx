import type { FoodType } from '@/types/pos';

export function FoodTypeBadge({ type }: { type: FoodType }) {
  if (type === 'veg') {
    return (
      <span
        title="Vegetarian"
        className="inline-flex items-center justify-center w-4 h-4 border-[1.5px] border-emerald-600 bg-emerald-50/70 rounded-[5px] shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-emerald-600" />
      </span>
    );
  }
  if (type === 'non_veg') {
    return (
      <span
        title="Non-Vegetarian"
        className="inline-flex items-center justify-center w-4 h-4 border-[1.5px] border-rose-600 bg-rose-50/70 rounded-[5px] shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-rose-600" />
      </span>
    );
  }
  if (type === 'egg') {
    return (
      <span
        title="Egg"
        className="inline-flex items-center justify-center w-4 h-4 border-[1.5px] border-amber-500 bg-amber-50/70 rounded-[5px] shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-amber-500" />
      </span>
    );
  }
  return (
    <span
      title="Beverage"
      className="inline-flex items-center justify-center w-4 h-4 border-[1.5px] border-sky-500 bg-sky-50/70 rounded-[5px] shrink-0"
    >
      <span className="w-2 h-2 rounded-full bg-sky-500" />
    </span>
  );
}

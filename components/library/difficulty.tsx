import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";

/** Rising bars, like signal strength: more of them lit is harder. The name stands beside it. */
export function LevelBars({ level }: { level: Level }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-end gap-[2px]">
      {LEVEL_NAMES.map((name, i) => (
        <span
          key={name}
          className={`w-[3.5px] rounded-[1px] ${i < level ? "bg-ink" : "bg-white/25"}`}
          style={{ height: 5 + i * 2.5 }}
        />
      ))}
    </span>
  );
}

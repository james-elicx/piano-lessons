/** Two empty staves while the music is on its way. */
export function SheetSkeleton() {
  return (
    <div role="status" className="absolute inset-0 flex flex-col justify-center gap-10 px-7">
      <span className="sr-only">Drawing the sheet music</span>
      {[0, 1].map((staff) => (
        <div key={staff} className="flex flex-col gap-[10px]">
          {[0, 1, 2, 3, 4].map((line) => (
            <div key={line} className="h-px bg-paper-line" />
          ))}
        </div>
      ))}
    </div>
  );
}
